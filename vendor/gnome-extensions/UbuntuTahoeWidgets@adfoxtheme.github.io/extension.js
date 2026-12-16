import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import { ClockWidget } from './modules/clockWidget.js';
import { WeatherWidget } from './modules/weatherWidget.js';
import { SystemWidget } from './modules/systemWidget.js';
import { CalendarWidget } from './modules/calendarWidget.js';
import { BatteryWidget } from './modules/batteryWidget.js';

export default class UbuntuTahoeWidgetsExtension extends Extension {
    enable() {
        console.log('[UbuntuTahoeWidgets] Enabling macOS Tahoe Widgets extension...');
        this._settings = this.getSettings();

        // Right column stack
        this._stackBox = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style: 'spacing: 12px;',
            reactive: false,
        });

        // Add to desktop background group
        Main.layoutManager._backgroundGroup.add_child(this._stackBox);

        // Build widgets based on settings
        this._buildWidgets();

        // Position widgets
        this._relayout();

        // Monitor changes
        this._monitorsChangedId = Main.layoutManager.connect('monitors-changed', () => this._relayout());

        // Overview show/hide animations
        this._overviewShowingId = Main.overview.connect('showing', () => {
            if (this._clockWidget) {
                this._clockWidget.ease({
                    opacity: 0,
                    duration: 200,
                    mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                });
            }
            this._stackBox.ease({
                opacity: 0,
                duration: 200,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        });

        this._overviewHiddenId = Main.overview.connect('hidden', () => {
            if (this._clockWidget) {
                this._clockWidget.ease({
                    opacity: 255,
                    duration: 200,
                    mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                });
            }
            this._stackBox.ease({
                opacity: 255,
                duration: 200,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        });

        // Watch settings changes
        this._settingsChangedIds = [
            this._settings.connect('changed::show-clock', () => this._rebuildAndRelayout()),
            this._settings.connect('changed::show-weather', () => this._rebuildAndRelayout()),
            this._settings.connect('changed::show-system', () => this._rebuildAndRelayout()),
            this._settings.connect('changed::show-calendar', () => this._rebuildAndRelayout()),
            this._settings.connect('changed::show-battery', () => this._rebuildAndRelayout()),
            this._settings.connect('changed::center-clock', () => this._relayout()),
            this._settings.connect('changed::show-on-all-monitors', () => this._relayout()),
            this._settings.connect('changed::clock-gap-x', () => this._relayout()),
            this._settings.connect('changed::clock-gap-y', () => this._relayout()),
            this._settings.connect('changed::stack-gap-x', () => this._relayout()),
            this._settings.connect('changed::stack-gap-y', () => this._relayout()),
        ];
    }

    _buildWidgets() {
        // Clock
        if (this._settings.get_boolean('show-clock')) {
            if (!this._clockWidget) {
                this._clockWidget = new ClockWidget();
                Main.layoutManager._backgroundGroup.add_child(this._clockWidget);
            }
        } else if (this._clockWidget) {
            this._clockWidget.destroy();
            this._clockWidget = null;
        }

        // Stack items in order: Weather, System, Lunar, Calendar, Battery
        // 1. Weather
        if (this._settings.get_boolean('show-weather')) {
            if (!this._weatherWidget) {
                this._weatherWidget = new WeatherWidget(this._settings);
                this._stackBox.add_child(this._weatherWidget);
            }
        } else if (this._weatherWidget) {
            this._weatherWidget.destroy();
            this._weatherWidget = null;
        }

        // 2. System
        if (this._settings.get_boolean('show-system')) {
            if (!this._systemWidget) {
                this._systemWidget = new SystemWidget();
                this._stackBox.add_child(this._systemWidget);
            }
        } else if (this._systemWidget) {
            this._systemWidget.destroy();
            this._systemWidget = null;
        }

        // 4. Calendar
        this._toggle('show-calendar', '_calendarWidget', () => new CalendarWidget());
        // 5. Battery
        this._toggle('show-battery', '_batteryWidget', () => new BatteryWidget());
    }

    _toggle(key, prop, make) {
        if (this._settings.get_boolean(key)) {
            if (!this[prop]) {
                this[prop] = make();
                this._stackBox.add_child(this[prop]);
            }
        } else if (this[prop]) {
            this[prop].destroy();
            this[prop] = null;
        }
    }

    _rebuildAndRelayout() {
        this._buildWidgets();
        this._relayout();
    }

    // Position the stack and clock (or live clones of them) on one monitor.
    _place(monitor, stack, clock) {
        const centered = this._settings.get_boolean('center-clock');
        const stackGapX = Math.min(this._settings.get_int('stack-gap-x'), monitor.width / 5);
        const stackGapY = Math.min(this._settings.get_int('stack-gap-y'), monitor.height / 2);
        const [, , stackWidth, stackHeight] = this._stackBox.get_preferred_size();
        const maxStackWidth = centered && clock
            ? monitor.width * 0.38 - stackGapX : monitor.width * 0.40;
        const stackScale = Math.max(0, Math.min(1, maxStackWidth / Math.max(1, stackWidth),
            (monitor.height - stackGapY - 64) / Math.max(1, stackHeight)));
        const rightWidth = stackWidth * stackScale;
        stack.set_scale(stackScale, stackScale);
        stack.set_position(
            Math.round(monitor.x + monitor.width - rightWidth - stackGapX),
            Math.round(monitor.y + stackGapY)
        );

        if (clock && this._clockWidget) {
            const clockGapX = this._settings.get_int('clock-gap-x');
            const clockGapY = this._settings.get_int('clock-gap-y');
            const clockWidth = this._clockWidget.width;
            const freeRight = stackWidth > 0 ? rightWidth + stackGapX + 12 : 0;
            const centeredWidth = monitor.width - 2 * freeRight;
            const clockScale = centered ? Math.min(1, Math.max(0.15, centeredWidth / clockWidth)) : 1;
            const clockX = centered ? (monitor.width - clockWidth * clockScale) / 2 : clockGapX;
            if (clock === this._clockWidget)
                clock.setCentered(centered);
            clock.set_scale(clockScale, clockScale);
            clock.set_position(
                Math.round(monitor.x + clockX),
                monitor.y + clockGapY
            );
        }
    }

    _destroyClones() {
        this._clones?.forEach(actor => actor.destroy());
        this._clones = [];
    }

    // Other monitors show live clones of the widget stack, so data is fetched once.
    _clone(source) {
        const clone = new Clutter.Clone({source, reactive: false});
        source.bind_property('opacity', clone, 'opacity', GObject.BindingFlags.SYNC_CREATE);
        Main.layoutManager._backgroundGroup.add_child(clone);
        this._clones.push(clone);
        return clone;
    }

    _relayout() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor) return;
        this._place(monitor, this._stackBox, this._clockWidget);

        this._destroyClones();
        if (!this._settings.get_boolean('show-on-all-monitors'))
            return;
        for (const other of Main.layoutManager.monitors) {
            if (other === monitor)
                continue;
            const stack = this._clone(this._stackBox);
            this._place(other, stack, null);
        }
    }

    disable() {
        console.log('[UbuntuTahoeWidgets] Disabling macOS Tahoe Widgets extension...');

        if (this._monitorsChangedId) {
            Main.layoutManager.disconnect(this._monitorsChangedId);
            this._monitorsChangedId = null;
        }
        if (this._overviewShowingId) {
            Main.overview.disconnect(this._overviewShowingId);
            this._overviewShowingId = null;
        }
        if (this._overviewHiddenId) {
            Main.overview.disconnect(this._overviewHiddenId);
            this._overviewHiddenId = null;
        }

        if (this._settingsChangedIds) {
            this._settingsChangedIds.forEach(id => this._settings.disconnect(id));
            this._settingsChangedIds = [];
        }

        this._destroyClones();
        if (this._clockWidget) {
            this._clockWidget.destroy();
            this._clockWidget = null;
        }
        if (this._weatherWidget) {
            this._weatherWidget.destroy();
            this._weatherWidget = null;
        }
        if (this._systemWidget) {
            this._systemWidget.destroy();
            this._systemWidget = null;
        }
        for (const prop of ['_calendarWidget', '_batteryWidget']) {
            if (this[prop]) {
                this[prop].destroy();
                this[prop] = null;
            }
        }

        if (this._stackBox) {
            this._stackBox.destroy();
            this._stackBox = null;
        }

        this._settings = null;
    }
}

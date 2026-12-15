import { Clutter, Gio, GLib, GObject, St } from './dependencies/gi.js';
import { Main } from './dependencies/shell/ui.js';
import { AnchoredMenu } from './anchoredMenu.js';

const STRIP_LIFT = -5;

export const StatusStrip = GObject.registerClass({
    Signals: {'menu-state-changed': {param_types: [GObject.TYPE_BOOLEAN]}},
}, class TahoeDockStatusStrip extends St.BoxLayout {
    _init() {
        super._init({
            style_class: 'tahoe-dock-status',
            style: 'spacing: 4px; margin-left: 2px;',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.translation_y = STRIP_LIFT;
        this._interfaceSettings = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});

        this._menus = new AnchoredMenu((menu, open) => {
            if (menu === Main.panel.statusArea.quickSettings?.menu)
                this._caret.icon_name = open ? 'pan-down-symbolic' : 'pan-up-symbolic';
            else if (menu === Main.panel.statusArea.dateMenu?.menu && !open)
                this._showDatePart(null);
            this.emit('menu-state-changed', open);
        });

        const status = new St.BoxLayout({style_class: 'tahoe-dock-status-icons', style: 'spacing: 9px;'});
        this._caret = new St.Icon({icon_size: 15, icon_name: 'pan-up-symbolic'});
        this._network = new St.Icon({icon_size: 20, icon_name: 'network-offline-symbolic'});
        this._volume = new St.Icon({icon_size: 20, icon_name: 'audio-volume-muted-symbolic'});
        this._battery = new St.Icon({icon_size: 22});
        this._percentage = new St.Label({
            style: 'font-size: 17px; font-weight: bold;',
            y_align: Clutter.ActorAlign.CENTER,
        });
        const battery = new St.BoxLayout({
            style_class: 'tahoe-dock-status-battery',
            style: 'spacing: 4px;',
            y_align: Clutter.ActorAlign.CENTER,
        });
        battery.add_child(this._battery);
        battery.add_child(this._percentage);
        for (const child of [this._caret, this._network, this._volume, battery])
            status.add_child(child);

        const quick = new St.Button({
            style_class: 'tahoe-dock-status-button tahoe-dock-status-quick',
            style: 'border-radius: 14px; padding: 3px 6px;',
            accessible_name: 'Cài đặt nhanh',
            y_align: Clutter.ActorAlign.CENTER,
            can_focus: true,
            child: status,
        });
        quick.connect('clicked', () => this._menus.toggle(Main.panel.statusArea.quickSettings?.menu, quick, St.Side.BOTTOM));
        const divider = () => new St.Widget({
            style: 'width: 1px; background-color: rgba(255,255,255,0.30); margin: 0 2px;',
            height: 26,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.add_child(divider());
        this.add_child(quick);
        this.add_child(divider());

        const clock = new St.BoxLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
            style: 'spacing: 6px;',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._time = new St.Label({
            style_class: 'tahoe-dock-status-time',
            style: 'font-size: 17px; font-weight: bold;',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._date = new St.Label({
            style_class: 'tahoe-dock-status-date',
            style: 'font-size: 17px; font-weight: bold;',
            y_align: Clutter.ActorAlign.CENTER,
        });
        clock.add_child(this._time);
        clock.add_child(this._date);
        const calendar = new St.Button({
            style_class: 'tahoe-dock-status-button tahoe-dock-status-clock',
            style: 'border-radius: 14px; padding: 3px 6px;',
            accessible_name: 'Ngày giờ và thông báo',
            y_align: Clutter.ActorAlign.CENTER,
            can_focus: true,
            child: clock,
        });
        this.add_child(calendar);

        calendar.connect('clicked', () => this._toggleDate(calendar, null));

        for (const button of [quick, calendar]) {
            button.set_pivot_point(0.5, 0.5);
            button.connect('notify::hover', () => button.ease({
                scale_x: button.hover ? 1.09 : 1,
                scale_y: button.hover ? 1.09 : 1,
                opacity: button.hover ? 255 : 225,
                duration: 160,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            }));
            button.connect('button-press-event', () => {
                button.ease({scale_x: 0.95, scale_y: 0.95, duration: 80});
                return Clutter.EVENT_PROPAGATE;
            });
            button.connect('button-release-event', () => {
                button.ease({scale_x: button.hover ? 1.09 : 1, scale_y: button.hover ? 1.09 : 1, duration: 120});
                return Clutter.EVENT_PROPAGATE;
            });
            button.opacity = 225;
        }

        this._update();
        const timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 2, () => {
            this._update();
            return GLib.SOURCE_CONTINUE;
        });
        this.connect('destroy', () => {
            GLib.source_remove(timer);
            this._menus.close();
            this._showDatePart(null);
        });
    }

    // The date menu has two columns: notifications and calendar. Each button
    // shows only its own column.
    _toggleDate(button, part) {
        const menu = Main.panel.statusArea.dateMenu?.menu;
        if (!menu)
            return;
        if (!(menu.isOpen && menu.sourceActor === button))
            this._showDatePart(part);
        this._menus.toggle(menu, button, St.Side.BOTTOM);
    }

    _showDatePart(part) {
        const list = Main.panel.statusArea.dateMenu?._messageList;
        const parent = list?.get_parent();
        if (!parent)
            return;
        const others = parent.get_children().filter(child => child !== list);
        list.visible = part !== 'calendar';
        others.forEach(child => {
            child.visible = part !== 'notifications';
        });
    }

    _update() {
        const now = GLib.DateTime.new_now_local();
        const format = this._interfaceSettings.get_string('clock-format');
        this._time.text = now.format(format === '12h' ? '%l:%M %p' : '%H:%M').trim();
        this._date.text = now.format('%x');

        const quick = Main.panel.statusArea.quickSettings;
        this._copyIcon(this._network, quick?._network, 'network-offline-symbolic');
        this._copyIcon(this._volume, quick?._volumeOutput, 'audio-volume-muted-symbolic');

        const system = quick?._system;
        const percentage = system?._percentageLabel?.text ??
            system?._systemItem?.powerToggle?.title ?? '';
        this._battery.visible = this._percentage.visible = percentage.includes('%');
        if (this._battery.visible) {
            this._copyIcon(this._battery, system, 'battery-symbolic');
            this._percentage.text = percentage;
        }
    }

    _copyIcon(target, indicator, fallback) {
        const source = indicator?.get_children().find(child => child instanceof St.Icon && child.visible);
        if (source?.gicon)
            target.gicon = source.gicon;
        else
            target.icon_name = source?.icon_name || fallback;
    }
});

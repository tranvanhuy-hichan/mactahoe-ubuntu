import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import St from 'gi://St';
import GObject from 'gi://GObject';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {QuickSettingsItem, SystemIndicator} from 'resource:///org/gnome/shell/ui/quickSettings.js';

const decoder = new TextDecoder();

function readFile(path) {
    try {
        const [ok, bytes] = GLib.file_get_contents(path);
        return ok ? decoder.decode(bytes) : '';
    } catch (e) {
        return '';
    }
}

function fmtSpeed(bytes) {
    if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB/s`;
    if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB/s`;
    return `${Math.round(bytes)} B/s`;
}

// One "label ...... value" row with a thin progress bar underneath.
class MetricRow {
    constructor(name) {
        this.actor = new St.BoxLayout({vertical: true, style_class: 'tahoe-metric', x_expand: true});
        const head = new St.BoxLayout({x_expand: true});
        this._name = new St.Label({text: name, style_class: 'tahoe-metric-name', x_expand: true});
        this._value = new St.Label({text: '–', style_class: 'tahoe-metric-value'});
        head.add_child(this._name);
        head.add_child(this._value);
        this._track = new St.Widget({style_class: 'tahoe-bar-track', x_expand: true});
        this._fill = new St.Widget({style_class: 'tahoe-bar-fill'});
        this._track.add_child(this._fill);
        this.actor.add_child(head);
        this.actor.add_child(this._track);
    }

    set(fraction, text) {
        fraction = Math.max(0, Math.min(1, fraction));
        const w = this._track.get_width() || 140;
        this._fill.set_size(Math.max(Math.round(w * fraction), fraction > 0 ? 4 : 0), -1);
        this._value.text = text;
    }
}

const MonitorCard = GObject.registerClass(
class TahoeMonitorCard extends QuickSettingsItem {
    _init() {
        super._init({style_class: 'tahoe-card', can_focus: false, reactive: false});
        const box = new St.BoxLayout({vertical: true, x_expand: true, style_class: 'tahoe-card-box'});
        this.child = box;
        this._cpu = new MetricRow('CPU');
        this._ram = new MetricRow('RAM');
        this._temp = new MetricRow('Temp');
        this._net = new MetricRow('Network');
        for (const r of [this._cpu, this._ram, this._temp, this._net]) box.add_child(r.actor);

        this._prevCpu = null;
        this._prevNet = null;
        this._tempPath = this._findTempPath();
        this._netPeak = 1024 * 1024;
    }

    _findTempPath() {
        for (let i = 0; i < 20; i++) {
            const base = `/sys/class/thermal/thermal_zone${i}`;
            const type = readFile(`${base}/type`).trim();
            if (!type) continue;
            if (type === 'x86_pkg_temp' || type === 'k10temp' || type === 'cpu-thermal')
                return `${base}/temp`;
        }
        return '/sys/class/thermal/thermal_zone0/temp';
    }

    update(dt) {
        // CPU
        const line = readFile('/proc/stat').split('\n')[0].trim().split(/\s+/).slice(1).map(Number);
        const idle = (line[3] || 0) + (line[4] || 0);
        const total = line.reduce((a, b) => a + b, 0);
        if (this._prevCpu) {
            const dT = total - this._prevCpu.total;
            const dI = idle - this._prevCpu.idle;
            const f = dT > 0 ? 1 - dI / dT : 0;
            this._cpu.set(f, `${Math.round(f * 100)}%`);
        }
        this._prevCpu = {idle, total};

        // RAM
        const mem = readFile('/proc/meminfo');
        const tot = parseInt(/MemTotal:\s+(\d+)/.exec(mem)?.[1] ?? '0');
        const avail = parseInt(/MemAvailable:\s+(\d+)/.exec(mem)?.[1] ?? '0');
        if (tot > 0) {
            const used = tot - avail;
            this._ram.set(used / tot, `${(used / 1048576).toFixed(1)} / ${(tot / 1048576).toFixed(0)} GB`);
        }

        // Temperature
        const t = parseInt(readFile(this._tempPath)) / 1000;
        if (!Number.isNaN(t)) this._temp.set(t / 100, `${Math.round(t)}°C`);

        // Network (down + up over all non-loopback interfaces)
        let rx = 0, tx = 0;
        for (const l of readFile('/proc/net/dev').split('\n').slice(2)) {
            const [iface, rest] = l.split(':');
            if (!rest || iface.trim() === 'lo') continue;
            const c = rest.trim().split(/\s+/).map(Number);
            rx += c[0] || 0;
            tx += c[8] || 0;
        }
        if (this._prevNet && dt > 0) {
            const down = Math.max(0, (rx - this._prevNet.rx) / dt);
            const up = Math.max(0, (tx - this._prevNet.tx) / dt);
            this._netPeak = Math.max(this._netPeak * 0.98, down + up, 1024 * 1024);
            this._net.set((down + up) / this._netPeak, `↓ ${fmtSpeed(down)}  ↑ ${fmtSpeed(up)}`);
        }
        this._prevNet = {rx, tx};
    }
});

const DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

const CalendarCard = GObject.registerClass(
class TahoeCalendarCard extends QuickSettingsItem {
    _init() {
        super._init({style_class: 'tahoe-card', can_focus: false, reactive: false});
        const box = new St.BoxLayout({vertical: true, x_expand: true, style_class: 'tahoe-card-box'});
        this.child = box;

        const top = new St.BoxLayout({x_expand: true, style_class: 'tahoe-cal-top'});
        const dateBox = new St.BoxLayout({vertical: true, x_expand: true});
        this._dow = new St.Label({style_class: 'tahoe-cal-dow'});
        this._day = new St.Label({style_class: 'tahoe-cal-day'});
        dateBox.add_child(this._dow);
        dateBox.add_child(this._day);
        const wBox = new St.BoxLayout({vertical: true, style_class: 'tahoe-weather'});
        const wTop = new St.BoxLayout();
        this._wIcon = new St.Icon({icon_size: 22, style_class: 'tahoe-weather-icon'});
        this._wTemp = new St.Label({text: '', style_class: 'tahoe-weather-temp', y_align: Clutter.ActorAlign.CENTER});
        wTop.add_child(this._wIcon);
        wTop.add_child(this._wTemp);
        this._wDesc = new St.Label({text: '', style_class: 'tahoe-weather-desc', x_align: Clutter.ActorAlign.END});
        this._wLoc = new St.Label({text: '', style_class: 'tahoe-weather-desc', x_align: Clutter.ActorAlign.END});
        wBox.add_child(wTop);
        wBox.add_child(this._wDesc);
        wBox.add_child(this._wLoc);
        top.add_child(dateBox);
        top.add_child(wBox);
        box.add_child(top);

        this._grid = new St.Widget({layout_manager: new Clutter.GridLayout(), style_class: 'tahoe-cal-grid', x_expand: true});
        box.add_child(this._grid);

        this._weather = null;
        this._weatherId = 0;
        this._initWeather();
        this.refresh();
    }

    async _initWeather() {
        try {
            const {WeatherClient} = await import('resource:///org/gnome/shell/misc/weather.js');
            this._weather = new WeatherClient();
            this._weatherId = this._weather.connect('changed', () => this._updateWeather());
            this._updateWeather();
        } catch (e) {
            this._wDesc.text = 'Weather n/a';
        }
    }

    _updateWeather() {
        const w = this._weather;
        if (!w) return;
        if (!w.hasLocation || !w.available) {
            this._wTemp.text = '';
            this._wDesc.text = w.hasLocation ? 'Unavailable' : 'Set location';
            this._wLoc.text = '';
            return;
        }
        const info = w.info;
        this._wIcon.icon_name = info.get_symbolic_icon_name();
        this._wTemp.text = ` ${info.get_temp_summary()}`;
        this._wDesc.text = info.get_conditions();
        this._wLoc.text = info.location?.get_city_name?.() ?? '';
    }

    refresh() {
        const now = GLib.DateTime.new_now_local();
        this._dow.text = now.format('%A').toUpperCase();
        this._day.text = now.format('%-d %B');

        this._grid.destroy_all_children();
        const lm = this._grid.layout_manager;
        const addCell = (text, col, row, cls) => {
            const l = new St.Label({text, style_class: cls, x_expand: true, x_align: Clutter.ActorAlign.CENTER});
            lm.attach(l, col, row, 1, 1);
        };
        DAYS.forEach((d, i) => addCell(d, i, 0, 'tahoe-cal-head'));

        const y = now.get_year(), m = now.get_month(), today = now.get_day_of_month();
        const first = GLib.DateTime.new_local(y, m, 1, 0, 0, 0);
        const offset = first.get_day_of_week() - 1; // Monday = 0
        const days = GLib.Date.get_days_in_month(m, y);
        for (let d = 1; d <= days; d++) {
            const idx = offset + d - 1;
            addCell(`${d}`, idx % 7, 1 + Math.floor(idx / 7),
                d === today ? 'tahoe-cal-cell tahoe-cal-today' : 'tahoe-cal-cell');
        }
    }

    destroy() {
        if (this._weather && this._weatherId) this._weather.disconnect(this._weatherId);
        this._weather = null;
        super.destroy();
    }
});

const Indicator = GObject.registerClass(
class TahoeWidgetsIndicator extends SystemIndicator {
    _init() {
        super._init();
        this.calendar = new CalendarCard();
        this.monitor = new MonitorCard();
        this.quickSettingsItems.push(this.calendar, this.monitor);
    }
});

export class TahoeQuickWidgetsManager {
    enable() {
        this._indicator = new Indicator();
        const qs = Main.panel.statusArea.quickSettings;
        qs.addExternalIndicator(this._indicator, 2);
        // Push the cards to the bottom of the grid.
        const grid = qs.menu._grid;
        for (const item of this._indicator.quickSettingsItems)
            grid.set_child_above_sibling(item, null);

        this._timer = 0;
        this._last = GLib.get_monotonic_time();
        this._menuId = qs.menu.connect('open-state-changed', (_m, open) => {
            if (open) this._start(); else this._stop();
        });
    }

    _start() {
        this._stop();
        this._last = GLib.get_monotonic_time();
        this._indicator.calendar.refresh();
        this._tick();
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 2, () => {
            this._tick();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _tick() {
        const now = GLib.get_monotonic_time();
        this._indicator.monitor.update((now - this._last) / 1e6);
        this._last = now;
    }

    _stop() {
        if (this._timer) {
            GLib.source_remove(this._timer);
            this._timer = 0;
        }
    }

    disable() {
        this._stop();
        if (this._menuId) {
            Main.panel.statusArea.quickSettings.menu.disconnect(this._menuId);
            this._menuId = 0;
        }
        this._indicator?.quickSettingsItems.forEach(i => i.destroy());
        this._indicator?.destroy();
        this._indicator = null;
    }
}

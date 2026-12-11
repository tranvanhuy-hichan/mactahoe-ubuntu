import St from 'gi://St';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import * as Drawing from './drawing.js';

function readNum(path) {
    try {
        const [ok, bytes] = GLib.file_get_contents(path);
        if (ok) return parseInt(new TextDecoder().decode(bytes).trim(), 10);
    } catch (e) { /* ignore */ }
    return NaN;
}

function readStr(path) {
    try {
        const [ok, bytes] = GLib.file_get_contents(path);
        if (ok) return new TextDecoder().decode(bytes).trim();
    } catch (e) { /* ignore */ }
    return '';
}

function findBattery() {
    for (const n of ['BAT0', 'BAT1', 'BAT2']) {
        if (GLib.file_test(`/sys/class/power_supply/${n}/capacity`, GLib.FileTest.EXISTS))
            return `/sys/class/power_supply/${n}`;
    }
    return null;
}

export const BatteryWidget = GObject.registerClass(
class BatteryWidget extends St.DrawingArea {
    _init() {
        super._init({width: 340, height: 112});
        this._path = findBattery();
        this._read();
        this.connect('repaint', this._onRepaint.bind(this));
        this._timerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 20, () => {
            this._read();
            this.queue_repaint();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _read() {
        const p = this._path;
        if (!p) { this._b = null; return; }
        const pct = readNum(`${p}/capacity`);
        const status = readStr(`${p}/status`);
        let hours = NaN;
        const power = readNum(`${p}/power_now`);
        const energy = readNum(`${p}/energy_now`);
        const full = readNum(`${p}/energy_full`);
        if (power > 0) {
            if (status === 'Discharging') hours = energy / power;
            else if (status === 'Charging') hours = (full - energy) / power;
        }
        this._b = {pct, status, hours};
    }

    _onRepaint(area) {
        const cr = area.get_context();
        const width = 340, height = 112;
        Drawing.drawCard(cr, 0, 0, width, height, 24,
            [0.10, 0.19, 0.16, 0.96], [0.05, 0.09, 0.08, 0.98], 0.15);

        Drawing.drawText(cr, 22, 33, 'Pin', 15, Drawing.COLORS.sysText, true, 'left', 'SF Pro Display');
        const b = this._b;
        if (!b || isNaN(b.pct)) {
            Drawing.drawText(cr, 22, 70, 'Không có pin', 11, Drawing.COLORS.sysSub, false);
            return;
        }
        const charging = b.status === 'Charging';
        const color = charging || b.pct > 40 ? Drawing.COLORS.green
            : b.pct > 20 ? Drawing.COLORS.orange : [1.0, 0.27, 0.23, 1];

        const cx = width - 58, cy = 56;
        Drawing.drawRing(cr, cx, cy, 30, 7, b.pct, color);
        Drawing.drawText(cr, cx, cy + 6, `${b.pct}%`, 15, Drawing.COLORS.sysText, true, 'center');

        const label = charging ? 'Đang sạc' : b.status === 'Full' ? 'Đã đầy'
            : b.status === 'Discharging' ? 'Đang dùng pin' : 'Đã cắm sạc';
        Drawing.drawText(cr, 22, 68, label, 12, color, true, 'left');
        if (!isNaN(b.hours) && isFinite(b.hours)) {
            const h = Math.floor(b.hours), m = Math.round((b.hours - h) * 60);
            const t = `${h}h ${String(m).padStart(2, '0')}m ${charging ? 'đến khi đầy' : 'còn lại'}`;
            Drawing.drawText(cr, 22, 90, t, 10, Drawing.COLORS.sysSub, false, 'left');
        }
    }

    destroy() {
        if (this._timerId) {
            GLib.source_remove(this._timerId);
            this._timerId = null;
        }
        super.destroy();
    }
});

import St from 'gi://St';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Clutter from 'gi://Clutter';
import * as Drawing from './drawing.js';
import { convertSolarToLunar, canChiYear } from './lunarCalc.js';

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

export const CalendarWidget = GObject.registerClass(
class CalendarWidget extends St.DrawingArea {
    _init() {
        super._init({width: 340, height: 316, reactive: true, track_hover: true});
        this.connect('repaint', this._onRepaint.bind(this));
        this.connect('button-press-event', (actor, event) => {
            if (event.get_button() === 1) {
                try {
                    Gio.AppInfo.create_from_commandline('gnome-calendar', null, Gio.AppInfoCreateFlags.NONE).launch([], null);
                } catch (e) { /* ignore */ }
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });
        this._timerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 60, () => {
            this.queue_repaint();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _onRepaint(area) {
        const cr = area.get_context();
        const width = 340, height = 316;
        const now = new Date();
        const year = now.getFullYear(), month = now.getMonth(), today = now.getDate();

        Drawing.drawCard(cr, 0, 0, width, height, 26,
            [0.12, 0.15, 0.20, 0.95], [0.06, 0.07, 0.10, 0.97], 0.15);

        Drawing.drawText(cr, 22, 33, `Tháng ${month + 1}`, 15, Drawing.COLORS.sysText, true, 'left', 'SF Pro Display');
        Drawing.drawText(cr, width - 22, 33, String(year), 12, Drawing.COLORS.sysSub, false, 'right');
        const tl = convertSolarToLunar(today, month + 1, year);
        Drawing.drawText(cr, 22, 51,
            `Âm lịch: ${tl.day} tháng ${tl.month}${tl.leap ? ' nhuận' : ''} · ${canChiYear(tl.year)}`,
            11.5, Drawing.COLORS.gold, false, 'left');

        const colW = (width - 28) / 7;
        WEEKDAYS.forEach((d, i) => {
            const color = i === 6 ? [1.0, 0.42, 0.40, 0.9] : Drawing.COLORS.sysMuted;
            Drawing.drawText(cr, 14 + colW * (i + 0.5), 80, d, 11.5, color, true, 'center');
        });

        const first = (new Date(year, month, 1).getDay() + 6) % 7; // Monday = 0
        const days = new Date(year, month + 1, 0).getDate();
        for (let d = 1; d <= days; d++) {
            const idx = first + d - 1;
            const col = idx % 7, row = Math.floor(idx / 7);
            const cx = 14 + colW * (col + 0.5);
            const cy = 112 + row * 33;
            if (d === today) {
                cr.setSourceRGBA(1.0, 0.27, 0.23, 1);
                cr.arc(cx, cy - 5, 12.5, 0, 2 * Math.PI);
                cr.fill();
            }
            const color = d === today ? Drawing.COLORS.white
                : col === 6 ? [1.0, 0.5, 0.48, 0.95] : Drawing.COLORS.sysText;
            Drawing.drawText(cr, cx, cy + 1, String(d), 14, color, d === today, 'center');
            const lu = convertSolarToLunar(d, month + 1, year);
            const label = lu.day === 1 ? `${lu.day}/${lu.month}` : String(lu.day);
            Drawing.drawText(cr, cx, cy + 16, label, 9.5,
                lu.day === 1 ? Drawing.COLORS.gold : Drawing.COLORS.sysMuted, false, 'center');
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

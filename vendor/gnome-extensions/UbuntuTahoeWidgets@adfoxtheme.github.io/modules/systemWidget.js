import St from 'gi://St';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Clutter from 'gi://Clutter';
import * as Drawing from './drawing.js';
import { readSystemMetrics } from './systemMetrics.js';

export const SystemWidget = GObject.registerClass(
class SystemWidget extends St.DrawingArea {
    _init() {
        this._metrics = readSystemMetrics();
        const initHeight = 219;

        super._init({
            width: 340,
            height: initHeight,
            reactive: true,
            track_hover: true,
        });

        this.connect('repaint', this._onRepaint.bind(this));

        // Click to open GNOME System Monitor
        this.connect('button-press-event', (actor, event) => {
            if (event.get_button() === 1) {
                try {
                    const app = Gio.AppInfo.create_from_commandline('gnome-system-monitor', null, Gio.AppInfoCreateFlags.NONE);
                    if (app) app.launch([], null);
                } catch (e) {
                    // ignore
                }
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });

        // 2-second update interval for responsive resource graphs
        this._timerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 2, () => {
            this._metrics = readSystemMetrics();
            this._updateDimensions();
            this.queue_repaint();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _updateDimensions() {
        const hasGpu = !!(this._metrics?.gpu?.hasGpu);
        const targetHeight = 219;
        if (this.height !== targetHeight) {
            this.height = targetHeight;
            this.queue_relayout();
        }
    }

    _onRepaint(area) {
        const cr = area.get_context();
        const width = 340;
        const m = this._metrics;
        const hasGpu = !!(m.gpu && m.gpu.hasGpu);
        const height = 219;
        const short = t => String(t).replace(/\s*\/\s*/, '/');

        Drawing.drawCard(
            cr, 0, 0, width, height, 26,
            [0.13, 0.13, 0.16, 0.95],
            [0.065, 0.065, 0.085, 0.97],
            0.15
        );

        Drawing.drawText(cr, 22, 33, 'Hệ thống', 15, Drawing.COLORS.sysText, true, 'left', 'SF Pro Display');
        Drawing.drawText(cr, width - 22, 33, m.uptime, 9, Drawing.COLORS.sysSub, false, 'right');

        const items = [{
            name: 'CPU', pct: m.cpu.percent, color: Drawing.COLORS.blue,
            sub: m.cpu.temp !== null ? `${m.cpu.temp}°C` : '',
        }];
        if (hasGpu) {
            items.push({
                name: 'GPU', pct: m.gpu.util, color: Drawing.COLORS.green,
                sub: m.gpu.temp !== null ? `${m.gpu.temp}°C` : '',
            });
        }
        items.push({name: 'RAM', pct: m.ram.percent, color: Drawing.COLORS.purple, sub: short(m.ram.text)});
        items.push({name: 'SSD', pct: m.disk.percent, color: Drawing.COLORS.orange, sub: short(m.disk.text)});

        const colW = (width - 24) / items.length;
        items.forEach((it, i) => {
            const cx = 12 + colW * (i + 0.5);
            const cy = 88;
            Drawing.drawRing(cr, cx, cy, 27, 6.5, it.pct, it.color);
            Drawing.drawText(cr, cx, cy + 5, `${Math.round(it.pct)}%`, 13, Drawing.COLORS.sysText, true, 'center');
            Drawing.drawText(cr, cx, 138, it.name, 11, Drawing.COLORS.sysText, true, 'center');
            Drawing.drawText(cr, cx, 153, it.sub, 9, Drawing.COLORS.sysSub, false, 'center');
        });

        cr.setSourceRGBA(1, 1, 1, 0.08);
        cr.setLineWidth(1);
        cr.moveTo(22, 168);
        cr.lineTo(width - 22, 168);
        cr.stroke();

        Drawing.drawSystemIcon(cr, 'network', 22, 180, Drawing.COLORS.cyan);
        Drawing.drawText(cr, 44, 192, `Mạng  ·  ${m.net.interface}`, 10, Drawing.COLORS.sysSub, false);
        Drawing.drawText(cr, width - 22, 192, `↓ ${m.net.downText}   ↑ ${m.net.upText}`, 10, Drawing.COLORS.sysText, true, 'right');
    }

    destroy() {
        if (this._timerId) {
            GLib.source_remove(this._timerId);
            this._timerId = null;
        }
        super.destroy();
    }
});

import St from 'gi://St';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import PangoCairo from 'gi://PangoCairo';
import Gio from 'gi://Gio';
import GdkPixbuf from 'gi://GdkPixbuf';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Drawing from './drawing.js';

const LIGHT_TONE = [1.0, 1.0, 1.0];
const DARK_TONE = [0.07, 0.08, 0.10];

export const ClockWidget = GObject.registerClass(
class ClockWidget extends St.DrawingArea {
    _init() {
        super._init({
            width: 760,
            height: 300,
            reactive: false,
        });
        this._centered = false;
        this._tone = LIGHT_TONE;
        this._toneKey = null;
        this._pixbuf = null;
        this._bgSettings = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
        this._uiSettings = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._bgSignals = [
            this._bgSettings.connect('changed', () => this._resetWallpaper()),
            this._uiSettings.connect('changed::color-scheme', () => this._resetWallpaper()),
        ];

        this.connect('repaint', this._onRepaint.bind(this));

        this._timerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
            this.queue_repaint();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _resetWallpaper() {
        this._pixbuf = null;
        this._toneKey = null;
        this.queue_repaint();
    }

    _loadWallpaper() {
        if (this._pixbuf !== null)
            return this._pixbuf;
        this._pixbuf = false;
        try {
            const dark = this._uiSettings.get_string('color-scheme') === 'prefer-dark';
            let uri = this._bgSettings.get_string(dark ? 'picture-uri-dark' : 'picture-uri');
            if (!uri)
                uri = this._bgSettings.get_string('picture-uri');
            if (uri.startsWith('file://'))
                this._pixbuf = GdkPixbuf.Pixbuf.new_from_file_at_scale(
                    Gio.File.new_for_uri(uri).get_path(), 480, 480, true) ?? false;
        } catch (e) {
            this._pixbuf = false;
        }
        return this._pixbuf;
    }

    // Pick light or dark text from the wallpaper brightness behind the clock.
    _updateTone() {
        const monitor = Main.layoutManager.primaryMonitor;
        const [x, y] = this.get_transformed_position();
        const key = `${Math.round(x)},${Math.round(y)}`;
        if (key === this._toneKey)
            return;
        const pixbuf = this._loadWallpaper();
        if (!pixbuf || !monitor)
            return;
        this._toneKey = key;

        const w = pixbuf.get_width(), h = pixbuf.get_height();
        const channels = pixbuf.get_n_channels(), stride = pixbuf.get_rowstride();
        const data = pixbuf.get_pixels();
        const x0 = Math.max(0, Math.floor(((x - monitor.x) / monitor.width) * w));
        const x1 = Math.min(w, Math.ceil(((x - monitor.x + this.width * 0.7) / monitor.width) * w));
        const y0 = Math.max(0, Math.floor(((y - monitor.y + 40) / monitor.height) * h));
        const y1 = Math.min(h, Math.ceil(((y - monitor.y + this.height * 0.85) / monitor.height) * h));
        let sum = 0, count = 0;
        for (let j = y0; j < y1; j += 2) {
            for (let i = x0; i < x1; i += 2) {
                const o = j * stride + i * channels;
                sum += 0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2];
                count++;
            }
        }
        if (!count)
            return;
        this._tone = sum / count / 255 > 0.58 ? DARK_TONE : LIGHT_TONE;
    }

    setCentered(centered) {
        if (this._centered !== centered) {
            this._centered = centered;
            this.queue_repaint();
        }
    }

    _onRepaint(area) {
        this._updateTone();
        const cr = area.get_context();
        const now = new Date();
        const hours = String(now.getHours()).padStart(2, '0');
        const minutes = String(now.getMinutes()).padStart(2, '0');
        const seconds = now.getSeconds();

        const size = 200;
        const baselineY = 220;

        // Measure hours width using Pango with SF Pro Rounded Semibold
        const layout = PangoCairo.create_layout(cr);
        const desc = Pango.FontDescription.from_string(`SF Pro Rounded Semibold ${size}px`);
        layout.set_font_description(desc);
        layout.set_text(hours, -1);
        const [hoursWidth] = layout.get_pixel_size();
        layout.set_text(minutes, -1);
        const [minutesWidth] = layout.get_pixel_size();
        const colonWidth = Math.round(size * 0.30);
        const startX = this._centered ? (area.width - hoursWidth - minutesWidth - colonWidth) / 2 : 10;

        // 1. Draw Hours
        Drawing.drawGlassText(cr, startX, baselineY, hours, size, 'SF Pro Rounded', 'Semibold', this._tone);

        // 2. Draw Colon Dots (proportional vertical spacing)
        const colonX = startX + hoursWidth + colonWidth / 2;
        const colonAlpha = (seconds % 2 === 0) ? 0.88 : 0.45;
        cr.setSourceRGBA(this._tone[0], this._tone[1], this._tone[2], colonAlpha);

        // Upper dot
        cr.arc(colonX, baselineY - 88, 8.5, 0, 2 * Math.PI);
        cr.fill();

        // Lower dot
        cr.arc(colonX, baselineY - 38, 8.5, 0, 2 * Math.PI);
        cr.fill();

        // 3. Draw Minutes
        const minutesX = startX + hoursWidth + colonWidth;
        Drawing.drawGlassText(cr, minutesX, baselineY, minutes, size, 'SF Pro Rounded', 'Semibold', this._tone);
        cr.$dispose();
    }

    destroy() {
        this._bgSettings?.disconnect(this._bgSignals[0]);
        this._uiSettings?.disconnect(this._bgSignals[1]);
        this._bgSettings = this._uiSettings = null;
        if (this._timerId) {
            GLib.source_remove(this._timerId);
            this._timerId = null;
        }
        super.destroy();
    }
});

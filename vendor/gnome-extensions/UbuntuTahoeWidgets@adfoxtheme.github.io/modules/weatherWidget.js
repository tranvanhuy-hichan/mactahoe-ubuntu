import St from 'gi://St';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Clutter from 'gi://Clutter';
import * as Drawing from './drawing.js';
import { fetchWeather } from './openweather.js';
import { getTodayLunar } from './lunarCalc.js';

export const WeatherWidget = GObject.registerClass(
class WeatherWidget extends St.DrawingArea {
    _init(settings) {
        super._init({
            width: 340,
            height: 184,
            reactive: true,
            track_hover: true,
        });

        this._settings = settings;
        this._weatherData = {
            city: settings.get_string('weather-city') || 'Hà Nội',
            date: 'Đang tải…',
            temp: '--',
            high: '--',
            low: '--',
            feels: '--',
            humidity: '--',
            wind: '--',
            condition: 'Đang kết nối…',
            iconPath: null,
        };

        this.connect('repaint', this._onRepaint.bind(this));

        // Click to refresh or open weather
        this.connect('button-press-event', (actor, event) => {
            if (event.get_button() === 1) { // Left click
                this.refreshWeather();
                try {
                    const app = Gio.AppInfo.get_default_for_type('x-scheme-handler/weather', false);
                    if (app) app.launch([], null);
                } catch (e) {
                    // ignore
                }
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });

        this.refreshWeather();

        // Interval
        const intervalMinutes = Math.max(5, settings.get_int('weather-update-interval') || 15);
        this._timerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, intervalMinutes * 60, () => {
            this.refreshWeather();
            return GLib.SOURCE_CONTINUE;
        });

        // Listen for setting changes
        this._cityChangeId = settings.connect('changed::weather-city', () => this.refreshWeather());
        this._apiKeyChangeId = settings.connect('changed::weather-api-key', () => this.refreshWeather());
    }

    async refreshWeather() {
        try {
            const data = await fetchWeather({
                weatherApiKey: this._settings.get_string('weather-api-key'),
                weatherCity: this._settings.get_string('weather-city'),
                weatherLat: this._settings.get_double('weather-lat'),
                weatherLon: this._settings.get_double('weather-lon'),
            });
            this._weatherData = data;
            this.queue_repaint();
        } catch (e) {
            console.error('[UbuntuTahoeWidgets] Error refreshing weather:', e);
        }
    }

    _onRepaint(area) {
        const cr = area.get_context();
        const width = 340;
        const height = 184;

        // Card background with blue gradient and sheen
        Drawing.drawCard(
            cr, 0, 0, width, height, 26,
            [0.10, 0.30, 0.62, 0.97],
            [0.34, 0.63, 0.96, 0.97],
            0.20
        );

        // Halo circle behind icon
        cr.newPath();
        cr.setSourceRGBA(1, 1, 1, 0.07);
        cr.arc(width - 62, 52, 40, 0, 2 * Math.PI);
        cr.fill();

        const d = this._weatherData;
        Drawing.drawText(cr, 22, 32, d.city || 'Hà Nội', 14, Drawing.COLORS.white, true, 'left', 'SF Pro Display');
        Drawing.drawText(cr, 22, 48, d.date || '', 9, Drawing.COLORS.weatherSub, false, 'left');

        Drawing.drawText(cr, 22, 96, (d.temp || '--') + '°', 42, Drawing.COLORS.white, true, 'left', 'SF Pro Display');
        Drawing.drawText(cr, 22, 116, d.condition || 'Đang tải…', 11, Drawing.COLORS.weatherSub, false);
        Drawing.drawText(cr, width - 22, 116, `H:${d.high || '--'}°  L:${d.low || '--'}°`,
            10, Drawing.COLORS.weatherSub, false, 'right');

        Drawing.drawText(
            cr, 22, 136,
            `Cảm giác ${d.feels || '--'}°  •  Độ ẩm ${d.humidity || '--'}%  •  Gió ${d.wind || '--'} km/h`,
            8.6, Drawing.COLORS.weatherMuted, false
        );

        // Separator + lunar date
        cr.newPath();
        cr.setSourceRGBA(1, 1, 1, 0.18);
        cr.setLineWidth(1);
        cr.moveTo(22, 146.5);
        cr.lineTo(width - 22, 146.5);
        cr.stroke();

        const key = new Date().toDateString();
        if (this._lunarKey !== key) {
            this._lunarKey = key;
            this._lunar = getTodayLunar();
        }
        const l = this._lunar;
        Drawing.drawText(cr, 22, 168, 'Âm lịch', 9, Drawing.COLORS.weatherMuted, false);
        Drawing.drawText(cr, width - 22, 168,
            `${l.lunarDay} tháng ${l.lunarMonth}${l.lunarLeap ? ' nhuận' : ''}  ·  ${l.yearName}`,
            11, Drawing.COLORS.white, true, 'right');

        // Icon
        if (d.iconPath) {
            Drawing.drawImage(cr, d.iconPath, width - 110, 4, 96);
        }
    }

    destroy() {
        if (this._timerId) {
            GLib.source_remove(this._timerId);
            this._timerId = null;
        }
        if (this._cityChangeId) {
            this._settings.disconnect(this._cityChangeId);
            this._cityChangeId = null;
        }
        if (this._apiKeyChangeId) {
            this._settings.disconnect(this._apiKeyChangeId);
            this._apiKeyChangeId = null;
        }
        super.destroy();
    }
});

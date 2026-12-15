import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {QuickToggle, SystemIndicator} from 'resource:///org/gnome/shell/ui/quickSettings.js';

// Extra macOS-style toggles, each bound to a boolean GSettings key.
const TOGGLES = [
    {title: 'Hot Corner', icon: 'view-fullscreen-symbolic',
        schema: 'org.gnome.desktop.interface', key: 'enable-hot-corners'},
    {title: 'Animations', icon: 'media-playback-start-symbolic',
        schema: 'org.gnome.desktop.interface', key: 'enable-animations'},
    {title: 'Tap to Click', icon: 'input-touchpad-symbolic',
        schema: 'org.gnome.desktop.peripherals.touchpad', key: 'tap-to-click'},
    {title: 'Battery %', icon: 'battery-level-80-symbolic',
        schema: 'org.gnome.desktop.interface', key: 'show-battery-percentage'},
    {title: 'Mic Mute', icon: 'microphone-disabled-symbolic',
        schema: 'org.gnome.desktop.privacy', key: 'disable-microphone', invert: false},
];

const SettingToggle = GObject.registerClass(
class TahoeSettingToggle extends QuickToggle {
    _init(cfg) {
        super._init({title: cfg.title, iconName: cfg.icon, toggleMode: true});
        this._settings = new Gio.Settings({schema_id: cfg.schema});
        this._key = cfg.key;
        this._settings.bind(cfg.key, this, 'checked', Gio.SettingsBindFlags.DEFAULT);
    }

    destroy() {
        this._settings = null;
        super.destroy();
    }
});

const Indicator = GObject.registerClass(
class TahoeQuickIndicator extends SystemIndicator {
    _init() {
        super._init();
        this._toggles = [];
        for (const cfg of TOGGLES) {
            try {
                const t = new SettingToggle(cfg);
                this._toggles.push(t);
            } catch (e) {
                console.warn(`[UbuntuTahoe] quick toggle ${cfg.title} skipped:`, e);
            }
        }
        this.quickSettingsItems.push(...this._toggles);
    }
});

export class TahoeQuickSettingsManager {
    enable() {
        this._indicator = new Indicator();
        Main.panel.statusArea.quickSettings.addExternalIndicator(this._indicator);
    }

    disable() {
        this._indicator?.quickSettingsItems.forEach(i => i.destroy());
        this._indicator?.destroy();
        this._indicator = null;
    }
}

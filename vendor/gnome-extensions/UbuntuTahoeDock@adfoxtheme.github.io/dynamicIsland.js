import { Clutter, Gio, GLib, GObject, Pango, St } from './dependencies/gi.js';
import { Main } from './dependencies/shell/ui.js';
import { Extension } from './dependencies/shell/extensions/extension.js';
import { BarLevel } from 'resource:///org/gnome/shell/ui/barLevel.js';

const DISPLAY_MS = 1650;
const TOP_OFFSET = 10;
const ART_STYLE = 'border-radius: 13px; background-color: rgba(255, 255, 255, 0.14); margin-right: 5px;';

export const DynamicIsland = GObject.registerClass(
class TahoeDynamicIsland extends St.BoxLayout {
    _init(settings, monitorIndex) {
        this._settings = settings;
        this._index = monitorIndex;
        super._init({
            style_class: 'tahoe-dynamic-island',
            style: 'min-height: 30px; color: #f5f8f6; background-color: rgba(8, 12, 16, 0.94); ' +
                'border: 1px solid rgba(210, 230, 225, 0.30); border-radius: 18px; ' +
                'spacing: 4px; padding: 3px 7px;',
        });

        this._mediaBox = new St.BoxLayout({style_class: 'tahoe-island-media'});
        this.add_child(this._mediaBox);
        this._art = new St.Icon({
            icon_name: 'audio-x-generic-symbolic', icon_size: 18,
            x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER,
        });
        this._title = new St.Label({
            style_class: 'tahoe-island-title',
            style: 'max-width: 190px; font-size: 11px; font-weight: 600;',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        const content = new St.BoxLayout({style_class: 'tahoe-island-content'});
        this._artBox = new St.Bin({
            style: ART_STYLE, width: 26, height: 26, y_align: Clutter.ActorAlign.CENTER,
            child: this._art,
        });
        content.add_child(this._artBox);
        content.add_child(this._title);
        const track = new St.Button({
            style_class: 'tahoe-island-track',
            can_focus: true,
            child: content,
        });
        track.connect('clicked', () => this._player?.raise());
        this._track = track;
        this._mediaBox.add_child(track);

        this._wave = new St.BoxLayout({
            style: 'spacing: 2px; margin: 0 4px 0 6px;', y_align: Clutter.ActorAlign.CENTER,
        });
        this._bars = [0.5, 1, 0.65, 0.85].map(f => {
            const bar = new St.Widget({
                style: 'width: 3px; border-radius: 2px; background-color: #5ab8ff;',
                height: 14, y_align: Clutter.ActorAlign.CENTER,
            });
            bar.set_pivot_point(0.5, 0.5);
            bar.scale_y = 0.3;
            bar._factor = f;
            this._wave.add_child(bar);
            return bar;
        });
        this._mediaBox.add_child(this._wave);
        this._waveTimer = 0;

        this._previous = this._addButton(this._mediaBox, 'media-skip-backward-symbolic', 'Bài trước',
            () => this._player?.previous());
        this._play = this._addButton(this._mediaBox, 'media-playback-start-symbolic', 'Phát',
            () => this._player?.playPause());
        this._next = this._addButton(this._mediaBox, 'media-skip-forward-symbolic', 'Bài tiếp theo',
            () => this._player?.next());

        this._idle = new St.BoxLayout({style_class: 'tahoe-island-content'});
        this._idleTime = new St.Label({
            style: 'font-size: 13px; font-weight: bold; margin: 0 3px 0 5px;',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._idle.add_child(this._idleTime);
        this.add_child(this._idle);

        this._feedback = new St.BoxLayout({style_class: 'tahoe-island-content', visible: false});
        this._feedbackIcon = new St.Icon({icon_size: 15});
        this._feedbackLabel = new St.Label({
            style_class: 'tahoe-island-feedback-label',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._level = new BarLevel({
            style_class: 'tahoe-island-level',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._feedback.add_child(this._feedbackIcon);
        this._feedback.add_child(this._feedbackLabel);
        this._feedback.add_child(this._level);
        this.add_child(this._feedback);

        this._battery = new St.BoxLayout({style: 'spacing: 4px; margin-left: 4px;', visible: false});
        this._batteryIcon = new St.Icon({icon_size: 17});
        this._batteryLabel = new St.Label({
            style: 'font-size: 13px; font-weight: bold;',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._battery.add_child(this._batteryIcon);
        this._battery.add_child(this._batteryLabel);
        this.add_child(this._battery);

        this._pin = this._addButton(this, 'view-pin-symbolic', 'Ghim Dynamic Island', () => {
            const list = this._settings.get_value('island-pinned-monitors').deepUnpack()
                .filter(i => i !== this._index);
            if (!this._isPinned())
                list.push(this._index);
            this._settings.set_value('island-pinned-monitors', new GLib.Variant('ai', list));
        });
        this._pinSignal = this._settings?.connect('changed::island-pinned-monitors', () => {
            this._syncPin();
            this._reposition();
        });
        this._interfaceSettings = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._syncPin();
        this._updateBattery();
        this._batteryTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT_IDLE, 5, () => {
            this._updateBattery();
            return GLib.SOURCE_CONTINUE;
        });

        const messages = Main.panel.statusArea.dateMenu?._messageList;
        this._media = messages?._messageView?._mediaSource ?? messages?._mediaSection?._mpris;
        this._playerSignals = new Map();
        this._mediaSignals = [];
        if (this._media) {
            this._mediaSignals.push(this._media.connect('player-added', (_, player) => this._watchPlayer(player)));
            this._mediaSignals.push(this._media.connect('player-removed', (_, player) => this._forgetPlayer(player)));
            for (const player of this._media.players ?? [])
                this._watchPlayer(player);
        }

        this._layoutSignal = Main.layoutManager.connect('monitors-changed', () => this._reposition());
        this._fullscreenSignal = global.display.connect('in-fullscreen-changed', () => this._reposition());
        this._overviewSignals = ['showing', 'hidden'].map(signal =>
            Main.overview.connect(signal, () => this._reposition()));
        this._hotEdge = new St.Widget({reactive: true, visible: false});
        this._hotEdge.connect('enter-event', () => {
            this._reveal();
            return Clutter.EVENT_PROPAGATE;
        });
        Main.layoutManager.addChrome(this._hotEdge);
        this._crowdVotes = 0;
        this._crowdTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 1000, () => {
            const monitor = this._monitor();
            const pinned = this._isPinned();
            if (pinned || this._revealed)
                return GLib.SOURCE_CONTINUE;
            // Only react once the new state has held for a moment, so windows
            // sliding past do not make the island blink.
            if (this._isCrowded(monitor) !== Boolean(this._crowded)) {
                if (++this._crowdVotes >= 2) {
                    this._crowdVotes = 0;
                    this._crowded = !this._crowded;
                    this._reposition();
                }
            } else {
                this._crowdVotes = 0;
            }
            return GLib.SOURCE_CONTINUE;
        });
        this.connect('notify::width', () => this._reposition());
        this.connect('destroy', () => this._disconnect());
        Main.layoutManager.addChrome(this);
        this._sync();
    }

    _addButton(parent, icon, label, callback) {
        const button = new St.Button({
            style_class: 'tahoe-island-button',
            style: 'min-width: 20px; border-radius: 12px; padding: 0 5px; color: #bfe6ff;',
            can_focus: true,
            accessible_name: label,
            child: new St.Icon({icon_name: icon, icon_size: 14}),
        });
        button.connect('clicked', callback);
        parent.add_child(button);
        return button;
    }

    _monitor() {
        return Main.layoutManager.monitors[this._index] ?? null;
    }

    _showLevel(icon, level, maxLevel) {
        if (Main.overview.visibleTarget || !Number.isFinite(level))
            return false;
        const name = icon?.get_names?.()[0] ?? '';
        let label;
        if (name.startsWith('audio-volume-'))
            label = 'Âm lượng';
        else if (name.startsWith('display-brightness'))
            label = 'Độ sáng';
        else if (name.startsWith('keyboard-brightness'))
            label = 'Đèn bàn phím';
        else
            return false;

        this._feedbackIcon.gicon = icon;
        this._feedbackLabel.text = `${label} ${Math.round(level * 100)}%`;
        this._level.maximum_value = Math.max(1, maxLevel || 1);
        this._level.value = level;
        this._feedback.show();
        this._mediaBox.hide();
        this._idle.hide();
        if (this._feedbackTimer)
            GLib.source_remove(this._feedbackTimer);
        this._feedbackTimer = GLib.timeout_add_once(GLib.PRIORITY_DEFAULT, DISPLAY_MS, () => {
            this._feedbackTimer = 0;
            this._feedback.hide();
            this._sync();
        });
        this._sync();
        if (this._fullscreen) {
            // Hidden island (fullscreen / crowded): pop it up just for the feedback.
            this._reveal();
            this._revealUntil = GLib.get_monotonic_time() + (DISPLAY_MS + 300) * 1000;
        }
        this._reposition();
        return true;
    }

    _watchPlayer(player) {
        if (!this._playerSignals.has(player))
            this._playerSignals.set(player, player.connect('changed', () => this._sync()));
        this._sync();
    }

    _forgetPlayer(player) {
        const signal = this._playerSignals.get(player);
        if (signal)
            player.disconnect(signal);
        this._playerSignals.delete(player);
        this._sync();
    }

    _sync() {
        const players = [...this._playerSignals.keys()];
        this._player = players.find(player => player.status === 'Playing') ?? players[0];
        const player = this._player;
        const key = player ? [player.trackTitle, player.trackCoverUrl, player.status,
            player.canGoPrevious, player.canGoNext, player.app?.get_id?.()].join('|') : '';
        const state = `${key}#${this._feedback.visible}`;
        if (state === this._syncState)
            return;
        this._syncState = state;
        this._mediaBox.visible = Boolean(player && !this._feedback.visible);
        this._idle.visible = !player && !this._feedback.visible;
        if (player) {
            this._title.text = player.trackTitle || player.source?.title || 'Đang phát';
            const art = player.trackCoverUrl;
            if (art?.startsWith('file://')) {
                // A background image is clipped by border-radius, giving a round cover.
                this._artBox.style = `${ART_STYLE} background-image: url("${art}"); background-size: cover;`;
                this._artBox.child = null;
            } else {
                this._artBox.style = ART_STYLE;
                this._artBox.child = this._art;
                if (player.app?.get_icon())
                    this._art.gicon = player.app.get_icon();
                else
                    this._art.icon_name = 'audio-x-generic-symbolic';
            }
            this._track.accessible_name = `Mở trình phát – ${this._title.text}`;
            // Browsers often report canGoPrevious/canGoNext wrongly even though
            // the buttons work, so they are always shown at full strength.
            this._previous.visible = this._next.visible = true;
            this._previous.opacity = this._next.opacity = 255;
            const playing = player.status === 'Playing';
            this._animateWave(playing);
            this._play.accessible_name = playing ? 'Tạm dừng' : 'Phát';
            this._play.child.icon_name = playing ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic';
        }
        this._reposition();
    }

    _animateWave(playing) {
        this._wavePlaying = playing;
        if (!playing) {
            if (this._waveTimer)
                GLib.source_remove(this._waveTimer);
            this._waveTimer = 0;
            this._bars.forEach(bar => bar.ease({scale_y: 0.3, duration: 200}));
            return;
        }
        if (this._waveTimer)
            return;
        // Transforms only (no relayout), and idle while the island is hidden.
        this._waveTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 420, () => {
            if (!this._shown || this.opacity === 0)
                return GLib.SOURCE_CONTINUE;
            this._bars.forEach(bar => bar.ease({
                scale_y: 0.3 + Math.random() * 0.7 * bar._factor,
                duration: 380,
                mode: Clutter.AnimationMode.EASE_IN_OUT_QUAD,
            }));
            return GLib.SOURCE_CONTINUE;
        });
    }

    _reposition() {
        const monitor = this._monitor();
        const pinned = this._isPinned();
        if (this._crowded === undefined)
            this._crowded = this._isCrowded(monitor);
        if (pinned)
            this._crowded = false;
        this._fullscreen = !pinned && (Boolean(monitor?.inFullscreen) || this._crowded);
        const overview = Boolean(Main.overview.visibleTarget);
        if (!monitor || overview) {
            this._setShown(false, true);
            this._hotEdge.visible = false;
            this._stopRevealWatch();
            return;
        }
        // Fullscreen: hidden until the pointer touches the top edge.
        this._hotEdge.visible = this._fullscreen;
        if (pinned && monitor.inFullscreen)
            this._stopRevealWatch();
        const edgeWidth = Math.round(monitor.width / 2);
        this._hotEdge.set_position(Math.round(monitor.x + (monitor.width - edgeWidth) / 2), monitor.y);
        this._hotEdge.set_size(edgeWidth, 3);
        if (this._fullscreen)
            this._setShown(Boolean(this._revealed));
        else {
            this._stopRevealWatch();
            this._setShown(true);
        }
        const px = Math.round(monitor.x + (monitor.width - this.width) / 2);
        const py = monitor.y + TOP_OFFSET;
        if (px !== this.x || py !== this.y)
            this.set_position(px, py);
    }

    _isPinned() {
        return Boolean(this._settings?.get_value('island-pinned-monitors').deepUnpack().includes(this._index));
    }

    _syncPin() {
        const pinned = this._isPinned();
        const dir = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
        this._pin.child.gicon = new Gio.FileIcon({
            file: Gio.File.new_for_path(`${dir}/icons/${pinned ? 'pin-on' : 'pin-off'}.svg`),
        });
        this._pin.style = 'min-width: 20px; border-radius: 12px; padding: 0 5px; background-color: transparent;';
        this._pin.accessible_name = pinned ? 'Bỏ ghim Dynamic Island' : 'Ghim Dynamic Island';
    }

    _updateTime() {
        const now = GLib.DateTime.new_now_local();
        const format = this._interfaceSettings?.get_string('clock-format');
        this._idleTime.text = now.format(format === '12h' ? '%l:%M %p' : '%H:%M').trim();
    }

    _updateBattery() {
        this._updateTime();
        const system = Main.panel.statusArea.quickSettings?._system;
        const text = system?._percentageLabel?.text ?? system?._systemItem?.powerToggle?.title ?? '';
        const match = /\d+\s*%/.exec(text);
        this._battery.visible = Boolean(match);
        if (!match || this._batteryLabel.text === match[0].replace(/\s/g, ''))
            return;
        this._batteryLabel.text = match[0].replace(/\s/g, '');
        const source = system?.get_children().find(c => c instanceof St.Icon && c.visible);
        if (source?.gicon)
            this._batteryIcon.gicon = source.gicon;
        else
            this._batteryIcon.icon_name = source?.icon_name || 'battery-symbolic';
    }

    // The island stays "visible" (so its size and position are always
    // up to date) and is only faded; it is taken out of the input region
    // while hidden so it never blocks clicks.
    _setShown(shown, immediate = false) {
        if (this._shown === shown && !immediate)
            return;
        this._shown = shown;
        this.remove_all_transitions();
        this.set_pivot_point(0.5, 0);
        const layout = Main.layoutManager;
        const track = on => {
            try {
                layout.untrackChrome(this);
                if (on)
                    layout.trackChrome(this, {affectsInputRegion: true});
            } catch (e) {
                // Not tracked yet.
            }
        };
        if (shown) {
            this.reactive = true;
            track(true);
            if (immediate) {
                this.set({opacity: 255, translation_y: 0});
                return;
            }
            this.ease({
                opacity: 255, translation_y: 0,
                duration: 220, mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
            });
        } else {
            this.reactive = false;
            track(false);
            if (immediate) {
                this.set({opacity: 0, translation_y: -14});
                return;
            }
            this.ease({
                opacity: 0, translation_y: -14,
                duration: 180, mode: Clutter.AnimationMode.EASE_IN_QUAD,
            });
        }
    }

    _isCrowded(monitor) {
        if (!monitor || monitor.inFullscreen)
            return false;
        const width = Math.max(this.width, 280) + 24;
        const left = monitor.x + (monitor.width - width) / 2;
        const bottom = monitor.y + TOP_OFFSET + Math.max(this.height, 30) + 6;
        const workspace = global.workspace_manager.get_active_workspace();
        return workspace.list_windows().some(window => {
            if (window.minimized || window.window_type !== 0 ||
                window.get_monitor() !== this._index)
                return false;
            const r = window.get_frame_rect();
            return r.x < left + width && r.x + r.width > left &&
                r.y < bottom && r.y + r.height > monitor.y;
        });
    }

    _reveal() {
        if (!this._fullscreen || this._revealed)
            return;
        this._revealed = true;
        this._revealUntil = GLib.get_monotonic_time() + 1500000;
        this._reposition();
        this._revealWatch = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
            const [x, y] = global.get_pointer();
            const monitor = this._monitor();
            const left = monitor.x + (monitor.width - this.width) / 2;
            const margin = 40;
            // The pointer arrives from the very top edge, so everything from
            // the edge down to just below the island counts as "on it".
            const inside = x >= left - margin && x <= left + this.width + margin &&
                y <= monitor.y + TOP_OFFSET + this.height + margin;
            const onEdge = y <= monitor.y + 3 &&
                x >= monitor.x + monitor.width / 4 && x <= monitor.x + monitor.width * 0.75;
            if (inside || onEdge || GLib.get_monotonic_time() < this._revealUntil)
                return GLib.SOURCE_CONTINUE;
            this._revealWatch = 0;
            this._revealed = false;
            this._reposition();
            return GLib.SOURCE_REMOVE;
        });
    }

    _stopRevealWatch() {
        if (this._revealWatch)
            GLib.source_remove(this._revealWatch);
        this._revealWatch = 0;
        this._revealed = false;
    }

    _disconnect() {
        this._stopRevealWatch();
        this._interfaceSettings = null;
        if (this._pinSignal)
            this._settings?.disconnect(this._pinSignal);
        if (this._batteryTimer)
            GLib.source_remove(this._batteryTimer);
        if (this._waveTimer)
            GLib.source_remove(this._waveTimer);
        if (this._crowdTimer)
            GLib.source_remove(this._crowdTimer);
        this._hotEdge?.destroy();
        if (this._feedbackTimer)
            GLib.source_remove(this._feedbackTimer);
        Main.layoutManager.disconnect(this._layoutSignal);
        global.display.disconnect(this._fullscreenSignal);
        this._overviewSignals.forEach(id => Main.overview.disconnect(id));
        this._mediaSignals.forEach(id => this._media.disconnect(id));
        for (const [player, signal] of this._playerSignals)
            player.disconnect(signal);
        this._playerSignals.clear();
    }
});


// One island per monitor, rebuilt when monitors are added or removed.
export class IslandManager {
    constructor(settings) {
        this._settings = settings;
        this._islands = [];
        this._build();
        this._monitorsSignal = Main.layoutManager.connect('monitors-changed', () => this._build());

        const osd = Main.osdWindowManager;
        if (typeof osd?._showOsdWindow === 'function') {
            this._osdInjection = new Extension.InjectionManager();
            const manager = this;
            this._osdInjection.overrideMethod(osd, '_showOsdWindow', original =>
                function (monitorIndex, icon, label, level, maxLevel) {
                    const island = manager._islands.find(i => i._index === monitorIndex);
                    if (island?._showLevel(icon, level, maxLevel))
                        return;
                    return original.call(this, monitorIndex, icon, label, level, maxLevel);
                });
        }
    }

    _build() {
        this._islands.forEach(island => island.destroy());
        this._islands = Main.layoutManager.monitors.map((_m, index) =>
            new DynamicIsland(this._settings, index));
    }

    destroy() {
        Main.layoutManager.disconnect(this._monitorsSignal);
        this._osdInjection?.clear();
        this._islands.forEach(island => island.destroy());
        this._islands = [];
    }
}

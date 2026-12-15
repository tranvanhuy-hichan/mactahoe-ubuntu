import { Clutter, Gio, GLib, GObject, Pango, St } from './dependencies/gi.js';
import { Main } from './dependencies/shell/ui.js';
import { Extension } from './dependencies/shell/extensions/extension.js';
import { BarLevel } from 'resource:///org/gnome/shell/ui/barLevel.js';

const DISPLAY_MS = 1650;
const TOP_OFFSET = 5;
const NOTICE_MS = 5000;
const ART_STYLE = 'border-radius: 13px; background-color: rgba(255, 255, 255, 0.14); margin-right: 5px;';

export const DynamicIsland = GObject.registerClass(
class TahoeDynamicIsland extends St.BoxLayout {
    _init(settings, monitorIndex, manager) {
        this._settings = settings;
        this._manager = manager;
        this._index = monitorIndex;
        super._init({
            style_class: 'tahoe-dynamic-island',
            style: 'min-height: 30px; color: #f5f8f6; background-color: rgb(8, 12, 16); ' +
                'border: 1px solid rgba(210, 230, 225, 0.30); border-radius: 18px; ' +
                'spacing: 12px; padding: 5px 15px;',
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

        this._idle = new St.BoxLayout({style_class: 'tahoe-island-content', style: 'spacing: 12px;', y_align: Clutter.ActorAlign.CENTER});
        this._idleTime = new St.Label({
            style: 'font-size: 15px; font-weight: bold;',
            y_align: Clutter.ActorAlign.CENTER,
        });
        // Text boxes reserve room for descenders, so digits sit a little high.
        this._idleTime.translation_y = 1;
        this._notifySettings = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
        this._dndIcon = new St.Icon({
            icon_name: 'notifications-disabled-symbolic', icon_size: 17, visible: false,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._idle.add_child(this._dndIcon);
        this._dndSignal = this._notifySettings.connect('changed::show-banners', () => this._syncDnd());
        this._syncDnd();
        this._timerChip = new St.Button({
            visible: false, can_focus: false,
            style: 'padding: 1px 9px; border-radius: 11px; background-color: rgba(126, 224, 138, 0.20);',
            y_align: Clutter.ActorAlign.CENTER,
            accessible_name: 'Hủy hẹn giờ',
            child: new St.Label({
                style: 'font-size: 14px; font-weight: bold; color: #7ee08a;',
                y_align: Clutter.ActorAlign.CENTER,
            }),
        });
        this._timerChip.connect('clicked', () => this._manager?.cancelTimer());
        this._idle.add_child(this._timerChip);
        const timeButton = new St.Button({
            child: this._idleTime, can_focus: false, style: 'padding: 0;',
            accessible_name: 'Đặt hẹn giờ',
        });
        timeButton.connect('clicked', () => this._setPicker(!this._picker.visible));
        this._idle.add_child(timeButton);
        this._netIcon = new St.Icon({
            icon_size: 17, icon_name: 'network-wireless-symbolic',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._idle.add_child(this._netIcon);
        this.add_child(this._idle);

        this._feedback = new St.BoxLayout({style_class: 'tahoe-island-content', visible: false});
        this._feedbackIcon = new St.Icon({icon_size: 16, style: 'margin-right: 8px;'});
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

        this._baseStyle = this.style;
        this._notice = new St.BoxLayout({style_class: 'tahoe-island-content', visible: false, reactive: true});
        this._noticeIcon = new St.Icon({icon_size: 34, style: 'margin-right: 12px;'});
        const text = new St.BoxLayout({vertical: true, y_align: Clutter.ActorAlign.CENTER});
        this._noticeTitle = new St.Label({style: 'font-size: 14px; font-weight: bold; max-width: 360px;'});
        this._noticeBody = new St.Label({style: 'font-size: 12px; color: rgba(255,255,255,0.8); max-width: 360px; max-height: 34px;'});
        for (const label of [this._noticeTitle, this._noticeBody])
            label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this._noticeBody.clutter_text.line_wrap = true;
        this._noticeBody.clutter_text.single_line_mode = false;
        text.add_child(this._noticeTitle);
        text.add_child(this._noticeBody);
        this._notice.add_child(this._noticeIcon);
        this._notice.add_child(text);
        this._notice.connect('button-release-event', () => {
            this._noticeAction?.();
            this._hideNotice();
            return Clutter.EVENT_STOP;
        });
        this.add_child(this._notice);

        this._picker = new St.BoxLayout({visible: false, style: 'spacing: 8px;', y_align: Clutter.ActorAlign.CENTER});
        this._picker.add_child(new St.Label({
            text: 'Hẹn giờ', style: 'font-size: 13px; font-weight: bold; margin-right: 4px;',
            y_align: Clutter.ActorAlign.CENTER,
        }));
        for (const minutes of [5, 10, 15, 20, 30, 60]) {
            const button = new St.Button({
                label: `${minutes} ph`, can_focus: false,
                style: 'padding: 3px 10px; border-radius: 12px; font-size: 13px; font-weight: bold; ' +
                    'background-color: rgba(255,255,255,0.16);',
            });
            button.connect('clicked', () => {
                this._manager?.startTimer(minutes);
                this._setPicker(false);
            });
            this._picker.add_child(button);
        }
        this.add_child(this._picker);

        this._battery = new St.BoxLayout({style: 'spacing: 5px;', y_align: Clutter.ActorAlign.CENTER, visible: false});
        this._batteryIcon = new St.Icon({icon_size: 17});
        this._batteryLabel = new St.Label({
            style: 'font-size: 15px; font-weight: bold;',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._batteryLabel.translation_y = -1;
        this._battery.add_child(this._batteryIcon);
        this._battery.add_child(this._batteryLabel);
        this.add_child(this._battery);

        // Double-click anywhere on the island pins / unpins it.
        this.reactive = true;
        this._lastPress = 0;
        this.connect('button-press-event', (_actor, event) => {
            if (event.get_button?.() === Clutter.BUTTON_SECONDARY) {
                this._toggleDnd();
                return Clutter.EVENT_STOP;
            }
            if (event.get_button?.() !== Clutter.BUTTON_PRIMARY)
                return Clutter.EVENT_PROPAGATE;
            const now = GLib.get_monotonic_time();
            const double = now - this._lastPress < 450000;
            this._lastPress = double ? 0 : now;
            if (!double)
                return Clutter.EVENT_PROPAGATE;
            this._togglePin();
            return Clutter.EVENT_STOP;
        });
        this._pinSignal = this._settings?.connect('changed::island-pinned-monitors', () => this._reposition());
        this._interfaceSettings = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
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
        for (const signal of ['enter-event', 'motion-event']) {
            this._hotEdge.connect(signal, () => {
                this._reveal();
                return Clutter.EVENT_PROPAGATE;
            });
        }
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
        // The icon may not be a plain themed icon, so look at every name it has.
        const names = `${(icon?.get_names?.() ?? []).join(' ')} ${icon?.to_string?.() ?? ''}`.toLowerCase();
        let label;
        if (names.includes('volume'))
            label = 'Âm lượng';
        else if (names.includes('keyboard') && names.includes('brightness'))
            label = 'Đèn bàn phím';
        else if (names.includes('brightness'))
            label = 'Độ sáng';
        else
            return false;
        // Some sources report 0..100 with a max of 100 instead of 0..1.
        if (maxLevel >= 10) {
            level /= maxLevel;
            maxLevel = 1;
        }

        this._feedbackIcon.gicon = icon;
        this._feedbackLabel.text = `${label} ${Math.round(level * 100)}%`;
        this._level.maximum_value = Math.max(1, maxLevel || 1);
        this._level.value = level;
        this._notice.hide();
        this._feedback.show();
        this._syncChrome();
        this._mediaBox.hide();
        this._idle.hide();
        if (this._feedbackTimer)
            GLib.source_remove(this._feedbackTimer);
        this._feedbackTimer = GLib.timeout_add_once(GLib.PRIORITY_DEFAULT, DISPLAY_MS, () => {
            this._feedbackTimer = 0;
            this._feedback.hide();
            this._syncState = null;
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

    showNotice(title, body, gicon, action) {
        if (Main.overview.visibleTarget)
            return;
        this._noticeTitle.text = title || '';
        this._noticeBody.text = body || '';
        this._noticeBody.visible = Boolean(body);
        if (gicon)
            this._noticeIcon.gicon = gicon;
        else
            this._noticeIcon.icon_name = 'preferences-system-notifications-symbolic';
        this._noticeAction = action;
        this.style = `${this._baseStyle} padding: 11px 20px 11px 14px; border-radius: 26px; min-height: 48px;`;
        this._feedback.hide();
        this._notice.show();
        this._syncChrome();
        this._mediaBox.hide();
        this._idle.hide();
        if (this._noticeTimer)
            GLib.source_remove(this._noticeTimer);
        this._noticeTimer = GLib.timeout_add_once(GLib.PRIORITY_DEFAULT, NOTICE_MS, () => {
            this._noticeTimer = 0;
            this._hideNotice();
        });
        if (this._fullscreen) {
            this._reveal();
            this._revealUntil = GLib.get_monotonic_time() + (NOTICE_MS + 300) * 1000;
        }
        this._reposition();
    }

    _hideNotice() {
        if (this._noticeTimer)
            GLib.source_remove(this._noticeTimer);
        this._noticeTimer = 0;
        this._noticeAction = null;
        this.style = this._baseStyle;
        this._notice.hide();
        this._syncState = null;
        this._sync();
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
        const state = `${key}#${this._feedback.visible}#${this._notice.visible}#${this._picker.visible}`;
        if (state === this._syncState)
            return;
        this._syncState = state;
        const covered = this._feedback.visible || this._notice.visible || this._picker.visible;
        this._mediaBox.visible = Boolean(player && !covered);
        this._idle.visible = !covered;
        this._syncChrome();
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
            this._bars.forEach(bar => {
                bar.scale_y = 0.3;
            });
            return;
        }
        if (this._waveTimer)
            return;
        // Discrete steps instead of running animations: the island repaints only
        // a few times a second, which keeps it calm on top of a playing video.
        this._waveTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 330, () => {
            if (!this._shown || this.opacity < 255)
                return GLib.SOURCE_CONTINUE;
            this._bars.forEach(bar => {
                bar.scale_y = 0.3 + Math.random() * 0.7 * bar._factor;
            });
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
        this._hotEdge.set_size(edgeWidth, 6);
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

    _syncDnd() {
        this._dndIcon.visible = !this._notifySettings.get_boolean('show-banners');
    }

    // Right-click: Do Not Disturb on / off.
    _toggleDnd() {
        const quiet = this._notifySettings.get_boolean('show-banners');
        this._notifySettings.set_boolean('show-banners', !quiet);
        this.showNotice(quiet ? 'Không làm phiền: Bật' : 'Không làm phiền: Tắt',
            quiet ? 'Thông báo ứng dụng được tạm ẩn' : 'Thông báo hiện lại bình thường',
            Gio.ThemedIcon.new(quiet ? 'notifications-disabled-symbolic' : 'preferences-system-notifications-symbolic'));
    }

    setTimer(seconds) {
        const active = seconds !== null && seconds !== undefined;
        this._timerChip.visible = active;
        if (!active)
            return;
        const h = Math.floor(seconds / 3600), m = Math.floor(seconds % 3600 / 60), sec = seconds % 60;
        const two = n => String(n).padStart(2, '0');
        this._timerChip.child.text = h ? `${h}:${two(m)}:${two(sec)}` : `${two(m)}:${two(sec)}`;
    }

    _setPicker(show) {
        if (this._pickerTimer)
            GLib.source_remove(this._pickerTimer);
        this._pickerTimer = 0;
        if (show) {
            this._notice.hide();
            this._feedback.hide();
            this._pickerTimer = GLib.timeout_add_once(GLib.PRIORITY_DEFAULT, 6000, () => {
                this._pickerTimer = 0;
                this._setPicker(false);
            });
        }
        this._picker.visible = show;
        this._syncState = null;
        this._sync();
    }

    _togglePin() {
        const list = this._settings.get_value('island-pinned-monitors').deepUnpack()
            .filter(i => i !== this._index);
        const pinned = !this._isPinned();
        if (pinned)
            list.push(this._index);
        this._settings.set_value('island-pinned-monitors', new GLib.Variant('ai', list));
        const dir = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
        this.showNotice(pinned ? 'Đã ghim' : 'Đã bỏ ghim',
            pinned ? 'Dynamic Island luôn hiển thị' : 'Dynamic Island tự ẩn khi bị che',
            new Gio.FileIcon({file: Gio.File.new_for_path(`${dir}/icons/${pinned ? 'pin-on' : 'pin-off'}.svg`)}));
    }

    _updateTime() {
        const now = GLib.DateTime.new_now_local();
        const format = this._interfaceSettings?.get_string('clock-format');
        this._idleTime.text = now.format(format === '12h' ? '%l:%M %p' : '%H:%M').trim();
    }

    // Battery and pin are hidden while a notice or volume bar takes the island.
    _syncChrome() {
        const covered = this._feedback.visible || this._notice.visible || this._picker.visible;
        this._battery.visible = Boolean(this._hasBattery) && !covered;
    }

    _updateNetwork() {
        const network = Main.panel.statusArea.quickSettings?._network;
        const source = network?.get_children().find(c => c instanceof St.Icon && c.visible);
        if (source?.gicon)
            this._netIcon.gicon = source.gicon;
        else
            this._netIcon.icon_name = source?.icon_name || 'network-offline-symbolic';
    }

    _updateBattery() {
        this._updateTime();
        this._updateNetwork();
        const system = Main.panel.statusArea.quickSettings?._system;
        const text = system?._percentageLabel?.text ?? system?._systemItem?.powerToggle?.title ?? '';
        const match = /\d+\s*%/.exec(text);
        this._hasBattery = Boolean(match);
        this._syncChrome();
        if (!match)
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
            const onEdge = y <= monitor.y + 6 &&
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
        if (this._dndSignal)
            this._notifySettings?.disconnect(this._dndSignal);
        if (this._batteryTimer)
            GLib.source_remove(this._batteryTimer);
        if (this._waveTimer)
            GLib.source_remove(this._waveTimer);
        if (this._crowdTimer)
            GLib.source_remove(this._crowdTimer);
        this._hotEdge?.destroy();
        if (this._feedbackTimer)
            GLib.source_remove(this._feedbackTimer);
        if (this._noticeTimer)
            GLib.source_remove(this._noticeTimer);
        if (this._pickerTimer)
            GLib.source_remove(this._pickerTimer);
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
        this._hookNotifications();
        this._watchSystem();
        this._monitorsSignal = Main.layoutManager.connect('monitors-changed', () => this._build());

        const osd = Main.osdWindowManager;
        if (typeof osd?._showOsdWindow === 'function') {
            this._osdInjection = new Extension.InjectionManager();
            const manager = this;
            this._osdInjection.overrideMethod(osd, '_showOsdWindow', original =>
                function (monitorIndex, icon, label, level, maxLevel) {
                    // GNOME aims brightness at the one display being changed, so show
                    // the feedback on every monitor's island instead.
                    const handled = manager._islands.map(island =>
                        island._showLevel(icon, level, maxLevel));
                    if (handled.some(Boolean))
                        return;
                    return original.call(this, monitorIndex, icon, label, level, maxLevel);
                });
        }
    }

    // System notifications are shown in the island of the primary monitor; the
    // default banner is made invisible but still runs, so the notification stays
    // in the list as usual.
    _hookNotifications() {
        const tray = Main.messageTray;
        this._bannerBin = tray?._bannerBin;
        if (this._bannerBin) {
            this._bannerBin.opacity = 0;
            this._bannerBin.reactive = false;
        }
        this._sourceSignals = new Map();
        this._bannerSettings = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
        const watch = source => {
            if (this._sourceSignals.has(source))
                return;
            this._sourceSignals.set(source, source.connect('notification-added', (_s, notification) =>
                this._onNotification(source, notification)));
        };
        tray?.getSources?.().forEach(watch);
        this._trayAdded = tray?.connect('source-added', (_t, source) => watch(source));
        this._trayRemoved = tray?.connect('source-removed', (_t, source) => {
            const id = this._sourceSignals.get(source);
            if (id)
                source.disconnect(id);
            this._sourceSignals.delete(source);
        });
    }

    // Charger and network events appear on every monitor's island.
    _notifyAll(title, body, gicon) {
        this._islands.forEach(island => island.showNotice(title, body, gicon));
    }

    startTimer(minutes) {
        this._timerEnd = GLib.get_monotonic_time() + minutes * 60 * 1000000;
        this._tickTimer();
        if (!this._timerSource)
            this._timerSource = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => this._tickTimer());
    }

    cancelTimer() {
        this._timerEnd = null;
        this._tickTimer();
    }

    _tickTimer() {
        if (!this._timerEnd) {
            this._islands.forEach(island => island.setTimer(null));
            this._timerSource = 0;
            return GLib.SOURCE_REMOVE;
        }
        const remaining = Math.ceil((this._timerEnd - GLib.get_monotonic_time()) / 1000000);
        if (remaining > 0) {
            this._islands.forEach(island => island.setTimer(remaining));
            return GLib.SOURCE_CONTINUE;
        }
        this._timerEnd = null;
        this._islands.forEach(island => island.setTimer(null));
        this._notifyAll('Hết giờ', 'Hẹn giờ đã kết thúc', Gio.ThemedIcon.new('alarm-symbolic'));
        try {
            global.display.get_sound_player().play_from_theme('alarm-clock-elapsed', 'Hẹn giờ', null);
        } catch (e) {
            // No sound theme; the notice is still shown.
        }
        this._timerSource = 0;
        return GLib.SOURCE_REMOVE;
    }

    _primaryIsland() {
        return this._islands.find(i => i._index === Main.layoutManager.primaryIndex) ?? this._islands[0];
    }

    _proxy(bus, name, path, iface, onChanged) {
        Gio.DBusProxy.new_for_bus(bus, Gio.DBusProxyFlags.NONE, null, name, path, iface, null, (_o, res) => {
            try {
                const proxy = Gio.DBusProxy.new_for_bus_finish(res);
                if (this._destroyed)
                    return;
                this._proxies.push([proxy, proxy.connect('g-properties-changed',
                    (p, changed) => onChanged(p, changed.deepUnpack()))]);
                onChanged(proxy, {}, true);
            } catch (e) {
                console.error(`[UbuntuTahoeDock] Cannot watch ${iface}:`, e);
            }
        });
    }

    // Plug / unplug the charger and connect to a network pop up in the island.
    _watchSystem() {
        this._proxies = [];
        let lastState = null;
        let lastPercent = null;
        this._proxy(Gio.BusType.SYSTEM, 'org.freedesktop.UPower',
            '/org/freedesktop/UPower/devices/DisplayDevice', 'org.freedesktop.UPower.Device',
            (proxy, changed, initial) => {
                const state = proxy.get_cached_property('State')?.unpack();
                const island = this._primaryIsland();
                island?._updateBattery();
                const level = Math.round(proxy.get_cached_property('Percentage')?.unpack() ?? 100);
                // Low battery: warn once as the charge crosses 20% and again at 10%.
                if (!initial && state === 2 && lastPercent !== null) {
                    for (const threshold of [10, 20]) {
                        if (lastPercent > threshold && level <= threshold) {
                            this._notifyAll(threshold === 10 ? 'Pin rất yếu' : 'Pin yếu',
                                `Còn ${level}%, hãy cắm sạc`,
                                Gio.ThemedIcon.new('battery-caution-symbolic'));
                            break;
                        }
                    }
                }
                lastPercent = level;
                if (initial || state === undefined || !('State' in changed)) {
                    if (initial)
                        lastState = state;
                    return;
                }
                // 1 charging, 4 fully charged and 5 waiting to charge all mean the charger is plugged in.
                const charging = value => value === 1 || value === 4 || value === 5;
                const percent = Math.round(proxy.get_cached_property('Percentage')?.unpack() ?? 0);
                if (charging(state) && !charging(lastState)) {
                    this._notifyAll('Đã cắm sạc', `Pin ${percent}%`,
                        Gio.ThemedIcon.new('battery-full-charging-symbolic'));
                } else if (state === 2 && charging(lastState)) {
                    this._notifyAll('Đã rút sạc', `Pin ${percent}%`,
                        Gio.ThemedIcon.new('battery-good-symbolic'));
                }
                lastState = state;
                // The icon in the quick settings updates a moment later.
                GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
                    this._primaryIsland()?._updateBattery();
                    return GLib.SOURCE_REMOVE;
                });
            });

        let lastConnection = null;
        this._proxy(Gio.BusType.SYSTEM, 'org.freedesktop.NetworkManager',
            '/org/freedesktop/NetworkManager', 'org.freedesktop.NetworkManager',
            (proxy, changed, initial) => {
                const path = proxy.get_cached_property('PrimaryConnection')?.unpack() ?? '/';
                if (initial) {
                    lastConnection = path;
                    return;
                }
                if (!('PrimaryConnection' in changed) || path === lastConnection)
                    return;
                lastConnection = path;
                if (path === '/')
                    return;
                Gio.DBusProxy.new_for_bus(Gio.BusType.SYSTEM, Gio.DBusProxyFlags.NONE, null,
                    'org.freedesktop.NetworkManager', path,
                    'org.freedesktop.NetworkManager.Connection.Active', null, (_o, res) => {
                        try {
                            const active = Gio.DBusProxy.new_for_bus_finish(res);
                            const id = active.get_cached_property('Id')?.unpack() ?? '';
                            const type = active.get_cached_property('Type')?.unpack() ?? '';
                            const wifi = type.includes('wireless');
                            this._notifyAll(
                                wifi ? 'Đã kết nối Wi-Fi' : 'Đã kết nối mạng', id,
                                Gio.ThemedIcon.new(wifi ? 'network-wireless-signal-excellent-symbolic' :
                                    'network-wired-symbolic'));
                        } catch (e) {
                            console.error('[UbuntuTahoeDock] Cannot read connection:', e);
                        }
                    });
            });
    }

    _onNotification(source, notification) {
        if (!this._bannerSettings.get_boolean('show-banners') ||
            source.policy?.showBanners === false || notification.isTransient)
            return;
        const island = this._islands.find(i => i._index === Main.layoutManager.primaryIndex) ?? this._islands[0];
        const gicon = notification.gicon ?? source.icon ?? null;
        island?.showNotice(notification.title || source.title, notification.body, gicon, () => {
            try {
                notification.activate();
            } catch (e) {
                console.error('[UbuntuTahoeDock] Cannot activate notification:', e);
            }
        });
    }

    _build() {
        this._islands.forEach(island => island.destroy());
        this._islands = Main.layoutManager.monitors.map((_m, index) =>
            new DynamicIsland(this._settings, index, this));
    }

    destroy() {
        this._destroyed = true;
        if (this._timerSource)
            GLib.source_remove(this._timerSource);
        this._timerSource = 0;
        for (const [proxy, id] of this._proxies ?? [])
            proxy.disconnect(id);
        this._proxies = [];
        Main.layoutManager.disconnect(this._monitorsSignal);
        this._osdInjection?.clear();
        if (this._bannerBin) {
            this._bannerBin.opacity = 255;
            this._bannerBin.reactive = true;
        }
        const tray = Main.messageTray;
        if (this._trayAdded)
            tray.disconnect(this._trayAdded);
        if (this._trayRemoved)
            tray.disconnect(this._trayRemoved);
        for (const [source, id] of this._sourceSignals ?? [])
            source.disconnect(id);
        this._sourceSignals?.clear();
        this._bannerSettings = null;
        this._islands.forEach(island => island.destroy());
        this._islands = [];
    }
}

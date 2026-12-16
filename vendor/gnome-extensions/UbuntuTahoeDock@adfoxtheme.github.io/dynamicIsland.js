import { Clutter, Gio, GLib, GObject, Pango, St } from './dependencies/gi.js';
import { Main } from './dependencies/shell/ui.js';
import { Extension } from './dependencies/shell/extensions/extension.js';
import Gvc from 'gi://Gvc';
import GUdev from 'gi://GUdev';
import { BarLevel } from 'resource:///org/gnome/shell/ui/barLevel.js';

const DISPLAY_MS = 1650;
const TOP_OFFSET = 5;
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
        // Download progress: size and speed next to a sliding bar (the total is not known).
        this._dlChip = new St.Button({
            visible: false, can_focus: false, accessible_name: 'Mở thư mục Tải xuống',
            style: 'padding: 1px 9px; border-radius: 11px; background-color: rgba(124, 196, 255, 0.18);',
            y_align: Clutter.ActorAlign.CENTER,
        });
        const dlBox = new St.BoxLayout({style: 'spacing: 7px;', y_align: Clutter.ActorAlign.CENTER});
        dlBox.add_child(new St.Icon({icon_name: 'folder-download-symbolic', icon_size: 14, style: 'color: #7cc4ff;'}));
        this._dlLabel = new St.Label({
            style: 'font-size: 13px; font-weight: bold; color: #7cc4ff;', y_align: Clutter.ActorAlign.CENTER,
        });
        const dlTrack = new St.Widget({
            style: 'width: 44px; height: 4px; border-radius: 2px; background-color: rgba(124, 196, 255, 0.25);',
            y_align: Clutter.ActorAlign.CENTER, clip_to_allocation: true,
        });
        this._dlBar = new St.Widget({style: 'width: 16px; height: 4px; border-radius: 2px; background-color: #7cc4ff;'});
        dlTrack.add_child(this._dlBar);
        dlBox.add_child(this._dlLabel);
        dlBox.add_child(dlTrack);
        this._dlChip.child = dlBox;
        this._dlChip.connect('clicked', () => this._manager?.openDownloads());
        this._idle.add_child(this._dlChip);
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
        this._noticeButtons = new St.BoxLayout({visible: false, y_align: Clutter.ActorAlign.CENTER});
        this._notice.add_child(this._noticeButtons);
        // Small button to dismiss the notice without running its action.
        const close = new St.Button({
            can_focus: false, accessible_name: 'Đóng',
            style: 'margin-left: 10px; padding: 3px; border-radius: 12px; background-color: rgba(255,255,255,0.14);',
            y_align: Clutter.ActorAlign.CENTER,
            child: new St.Icon({icon_name: 'window-close-symbolic', icon_size: 12}),
        });
        close.connect('clicked', () => this._hideNotice());
        this._notice.add_child(close);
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

        // Recording / microphone / camera indicators, shown at the left edge.
        this._privacyBox = new St.BoxLayout({
            style: 'spacing: 6px;', y_align: Clutter.ActorAlign.CENTER, visible: false,
        });
        this._privacyIcons = {
            rec: new St.Icon({icon_name: 'media-record-symbolic', icon_size: 14, style: 'color: #ff453a;', visible: false}),
            mic: new St.Button({
                visible: false, can_focus: false, accessible_name: 'Tắt/bật tiếng micro',
                child: new St.Icon({icon_name: 'microphone-sensitivity-high-symbolic', icon_size: 14, style: 'color: #ff9f0a;'}),
            }),
            cam: new St.Icon({icon_name: 'camera-web-symbolic', icon_size: 14, style: 'color: #32d74b;', visible: false}),
        };
        Object.values(this._privacyIcons).forEach(icon => this._privacyBox.add_child(icon));
        this._privacyIcons.mic.connect('clicked', () => this._manager?.toggleMic());
        this.insert_child_at_index(this._privacyBox, 0);

        // Screen recording: always visible while recording; click to stop.
        this._recChip = new St.Button({
            visible: false, can_focus: false, accessible_name: 'Dừng quay màn hình',
            style: 'padding: 2px 10px; border-radius: 13px; background-color: rgba(255, 69, 58, 0.9);',
            y_align: Clutter.ActorAlign.CENTER,
        });
        const recBox = new St.BoxLayout({style: 'spacing: 7px;', y_align: Clutter.ActorAlign.CENTER});
        recBox.add_child(new St.Icon({icon_name: 'media-playback-stop-symbolic', icon_size: 13, style: 'color: white;'}));
        this._recLabel = new St.Label({
            style: 'font-size: 13px; font-weight: bold; color: white;', y_align: Clutter.ActorAlign.CENTER,
        });
        recBox.add_child(this._recLabel);
        this._recChip.child = recBox;
        this._recChip.connect('clicked', () => this._manager?.stopRecording());
        this.insert_child_at_index(this._recChip, 0);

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
        if (Main.overview.visibleTarget)
            return false;
        // The icon may not be a plain themed icon, so look at every name it has.
        const names = `${(icon?.get_names?.() ?? []).join(' ')} ${icon?.to_string?.() ?? ''}`.toLowerCase();
        if (names.includes('microphone')) {
            if (this._settings?.get_boolean('island-show-keys') === false)
                return false;
            const muted = names.includes('muted') || names.includes('disabled');
            this.showNotice(muted ? 'Micro: Đã tắt' : 'Micro: Đã bật', '', icon, null, 1650);
            return true;
        }
        if (!Number.isFinite(level) || this._settings?.get_boolean('island-show-levels') === false)
            return false;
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

    showNotice(title, body, gicon, action, durationMs, buttons) {
        if (Main.overview.visibleTarget)
            return;
        const NOTICE_MS = durationMs ?? (this._settings?.get_int('island-notice-seconds') ?? 5) * 1000;
        this._noticeTitle.text = title || '';
        this._noticeBody.text = body || '';
        this._noticeBody.visible = Boolean(body);
        if (gicon)
            this._noticeIcon.gicon = gicon;
        else
            this._noticeIcon.icon_name = 'preferences-system-notifications-symbolic';
        this._noticeAction = action;
        this._noticeButtons.destroy_all_children();
        this._noticeButtons.visible = Boolean(buttons?.length);
        for (const item of buttons ?? []) {
            const button = new St.Button({
                label: item.label, can_focus: false,
                style: `margin-left: 8px; padding: 5px 14px; border-radius: 15px; font-size: 13px; font-weight: bold; ` +
                    `color: white; background-color: ${item.color ?? 'rgba(255,255,255,0.18)'};`,
            });
            button.connect('clicked', () => {
                this._hideNotice();
                item.callback?.();
            });
            this._noticeButtons.add_child(button);
        }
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
        // While recording the island stays put so the stop button is always reachable.
        this._fullscreen = !pinned && !this._recording && (Boolean(monitor?.inFullscreen) || this._crowded);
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
        const active = Object.entries(this._privacyIcons).filter(([, icon]) => icon.visible).length > 0;
        this._privacyBox.visible = active && !covered;
    }

    setDownload(info) {
        this._dlChip.visible = Boolean(info);
        if (!info) {
            this._dlRunning = false;
            this._dlBar.remove_all_transitions();
            return;
        }
        const speed = info.speed > 0 ? ` · ${GLib.format_size(info.speed)}/s` : '';
        this._dlLabel.text = `${info.count > 1 ? `${info.count} tệp · ` : ''}${GLib.format_size(info.bytes)}${speed}`;
        if (!this._dlRunning) {
            this._dlRunning = true;
            const slide = () => {
                if (!this._dlRunning)
                    return;
                this._dlBar.ease({
                    x: this._dlBar.x < 14 ? 28 : 0, duration: 700,
                    mode: Clutter.AnimationMode.EASE_IN_OUT_QUAD, onComplete: slide,
                });
            };
            slide();
        }
    }

    setRecording(text) {
        this._recording = text !== null && text !== undefined;
        this._recChip.visible = this._recording;
        if (this._recording)
            this._recLabel.text = `Dừng · ${text}`;
        this._syncChrome();
        this._reposition();
    }

    setPrivacy(state) {
        const muted = Boolean(this._manager?.micMuted());
        for (const [kind, icon] of Object.entries(this._privacyIcons))
            icon.visible = (Boolean(state?.[kind]) && !(kind === 'rec' && this._recording)) || (kind === 'mic' && muted);
        const micIcon = this._privacyIcons.mic.child;
        micIcon.icon_name = muted ? 'microphone-disabled-symbolic' : 'microphone-sensitivity-high-symbolic';
        micIcon.style = `color: ${muted ? '#ff453a' : '#ff9f0a'};`;
        this._syncChrome();
        this._reposition();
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
        this._dlRunning = false;
        this._dlBar?.remove_all_transitions();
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
            // MessageTray eases the bin back to opacity 255 for every banner, so
            // keep it hidden with a zero-size clip as well as forcing opacity.
            this._bannerBin.opacity = 0;
            this._bannerBin.reactive = false;
            this._bannerBin.set_clip(0, 0, 0, 0);
            this._bannerOpacitySignal = this._bannerBin.connect('notify::opacity', () => {
                if (this._bannerBin.opacity !== 0)
                    this._bannerBin.opacity = 0;
            });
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
    _notifyAll(title, body, gicon, key, durationMs) {
        if (key && !this._settings.get_boolean(key))
            return;
        this._islands.forEach(island => island.showNotice(title, body, gicon, null, durationMs));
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

    // Bluetooth devices connecting or disconnecting, with the device battery.
    _watchBluetooth() {
        const bus = Gio.DBus.system;
        this._btSubscription = bus.signal_subscribe('org.bluez', 'org.freedesktop.DBus.Properties',
            'PropertiesChanged', null, 'org.bluez.Device1', Gio.DBusSignalFlags.NONE,
            (_c, _sender, path, _iface, _signal, params) => {
                try {
                    const [, changed] = params.recursiveUnpack();
                    if (!('Connected' in changed))
                        return;
                    const connected = Boolean(changed.Connected);
                    // The battery interface shows up a moment after the connection.
                    GLib.timeout_add(GLib.PRIORITY_DEFAULT, connected ? 2000 : 0, () => {
                        this._announceBluetooth(path, connected);
                        return GLib.SOURCE_REMOVE;
                    });
                } catch (e) {
                    console.error('[UbuntuTahoeDock] Bluetooth event failed:', e);
                }
            });
    }

    // Wired headphones: the default output switches to a headphone port or sink.
    _watchWiredHeadphones() {
        this._wired = null;
        this._wiredSink = null;
        const check = () => {
            if (this._destroyed)
                return;
            const sink = this._mixer.get_default_sink();
            if (sink !== this._wiredSink) {
                if (this._wiredSink && this._wiredPortId)
                    this._wiredSink.disconnect(this._wiredPortId);
                this._wiredSink = sink;
                this._wiredPortId = sink ? sink.connect('notify::port', check) : 0;
            }
            if (!sink)
                return;
            const text = `${sink.get_name?.() ?? ''} ${sink.get_port?.()?.port ?? ''}`;
            const plugged = /headphone|headset/i.test(text) && !/bluez/i.test(text);
            const first = this._wired === null;
            if (plugged === this._wired)
                return;
            this._wired = plugged;
            if (first || !this._settings.get_boolean('island-show-bluetooth'))
                return;
            this._notifyAll(plugged ? 'Đã cắm tai nghe' : 'Đã rút tai nghe', 'Tai nghe có dây',
                Gio.ThemedIcon.new_from_names(['audio-headphones-symbolic']));
        };
        this._mixerStateId = this._mixer.connect('state-changed', check);
        this._mixerSinkId = this._mixer.connect('default-sink-changed', check);
    }

    _bluezGet(path, iface, callback) {
        Gio.DBus.system.call('org.bluez', path, 'org.freedesktop.DBus.Properties', 'GetAll',
            new GLib.Variant('(s)', [iface]), null, Gio.DBusCallFlags.NONE, 2000, null, (conn, res) => {
                try {
                    callback(conn.call_finish(res).recursiveUnpack()[0]);
                } catch (_e) {
                    callback(null);
                }
            });
    }

    _announceBluetooth(path, connected) {
        if (this._destroyed || !this._settings.get_boolean('island-show-bluetooth'))
            return;
        this._bluezGet(path, 'org.bluez.Device1', device => {
            if (!device || this._destroyed)
                return;
            const name = device.Alias || device.Name || 'Thiết bị Bluetooth';
            const iconName = device.Icon ? `${device.Icon}-symbolic` : 'bluetooth-active-symbolic';
            const icon = Gio.ThemedIcon.new_from_names([iconName, 'bluetooth-active-symbolic']);
            if (!connected) {
                this._notifyAll('Đã ngắt kết nối', name, icon);
                return;
            }
            this._bluezGet(path, 'org.bluez.Battery1', battery => {
                const percent = battery?.Percentage;
                this._notifyAll('Đã kết nối', Number.isFinite(percent) ? `${name} · Pin ${percent}%` : name, icon);
            });
        });
    }

    // Removable drives: click the notice to eject.
    _watchStorage() {
        this._volumeMonitor = Gio.VolumeMonitor.get();
        this._mountSignal = this._volumeMonitor.connect('mount-added', (_m, mount) => {
            if (!this._settings.get_boolean('island-show-usb') || mount.is_shadowed())
                return;
            const drive = mount.get_drive();
            const volume = mount.get_volume();
            if (!(drive?.is_removable() || drive?.can_eject() || volume?.can_eject()))
                return;
            const icon = mount.get_icon() ?? Gio.ThemedIcon.new('drive-removable-media-symbolic');
            this._primaryIsland()?.showNotice(`Đã cắm ${mount.get_name()}`, 'Nhấn để tháo ổ an toàn', icon,
                () => this._ejectMount(mount));
        });
    }

    // Any USB device plugged in or out: keyboards, mice, cameras, headsets...
    _watchUsb() {
        try {
            this._udev = new GUdev.Client({subsystems: ['usb']});
        } catch (e) {
            console.error('[UbuntuTahoeDock] Cannot watch USB:', e);
            return;
        }
        let lastKey = '';
        let lastTime = 0;
        this._udevSignal = this._udev.connect('uevent', (_c, action, device) => {
            if ((action !== 'add' && action !== 'remove') || device.get_devtype() !== 'usb_device')
                return;
            if (!this._settings.get_boolean('island-show-usb') || device.get_sysfs_attr('removable') === 'fixed')
                return;
            const interfaces = device.get_property('ID_USB_INTERFACES') ?? '';
            const klass = device.get_sysfs_attr('bDeviceClass');
            // Hubs say nothing useful, and drives already get their own notice on mount.
            if (klass === '09' || interfaces.includes(':08'))
                return;
            let icons = ['drive-removable-media-symbolic'];
            let kind = 'Thiết bị USB';
            if (interfaces.includes(':030101')) {
                icons = ['input-keyboard-symbolic'];
                kind = interfaces.includes(':030102') ? 'Bàn phím và chuột' : 'Bàn phím';
            } else if (interfaces.includes(':030102')) {
                icons = ['input-mouse-symbolic'];
                kind = 'Chuột';
            } else if (interfaces.includes(':0e')) {
                icons = ['camera-web-symbolic'];
                kind = 'Camera';
            } else if (interfaces.includes(':01')) {
                icons = ['audio-headset-symbolic'];
                kind = 'Thiết bị âm thanh';
            } else if (interfaces.includes(':03')) {
                icons = ['input-gaming-symbolic'];
                kind = 'Thiết bị nhập USB';
            }
            const model = (device.get_property('ID_MODEL_FROM_DATABASE') || device.get_property('ID_MODEL_ENC') ||
                device.get_property('ID_MODEL') || device.get_sysfs_attr('product') || '').replace(/\\x20/g, ' ').replace(/_/g, ' ');
            const vendor = (device.get_property('ID_VENDOR_FROM_DATABASE') || device.get_sysfs_attr('manufacturer') || '')
                .replace(/\\x20/g, ' ').replace(/_/g, ' ');
            const name = model || vendor || kind;
            const key = `${action}|${name}`;
            const now = GLib.get_monotonic_time();
            if (key === lastKey && now - lastTime < 2000000)
                return;
            lastKey = key;
            lastTime = now;
            this._notifyAll(action === 'add' ? `Đã cắm ${kind.toLowerCase()}` : `Đã rút ${kind.toLowerCase()}`, name,
                Gio.ThemedIcon.new_from_names([...icons, 'drive-removable-media-symbolic']), null, 3500);
        });
    }

    _ejectMount(mount) {
        const done = (finish, res) => {
            try {
                finish(res);
                this._notifyAll('Đã tháo an toàn', mount.get_name(),
                    Gio.ThemedIcon.new('media-eject-symbolic'), null, 2500);
            } catch (e) {
                this._notifyAll('Không tháo được ổ', e.message,
                    Gio.ThemedIcon.new('dialog-warning-symbolic'), null, 4000);
            }
        };
        const flags = Gio.MountUnmountFlags.NONE;
        if (mount.can_eject())
            mount.eject_with_operation(flags, null, null, (m, res) => done(r => m.eject_with_operation_finish(r), res));
        else
            mount.unmount_with_operation(flags, null, null, (m, res) => done(r => m.unmount_with_operation_finish(r), res));
    }

    // Caps Lock and Num Lock.
    _watchKeys() {
        try {
            const keymap = Clutter.get_default_backend().get_default_seat().get_keymap();
            let caps = keymap.get_caps_lock_state();
            let num = keymap.get_num_lock_state();
            const show = (title, on) => this._notifyAll(`${title}: ${on ? 'Bật' : 'Tắt'}`, '',
                Gio.ThemedIcon.new('input-keyboard-symbolic'), 'island-show-keys', 1400);
            this._keymap = keymap;
            this._keymapSignal = keymap.connect('state-changed', () => {
                const nextCaps = keymap.get_caps_lock_state();
                const nextNum = keymap.get_num_lock_state();
                if (nextCaps !== caps)
                    show('Caps Lock', nextCaps);
                if (nextNum !== num)
                    show('Num Lock', nextNum);
                caps = nextCaps;
                num = nextNum;
            });
        } catch (e) {
            console.error('[UbuntuTahoeDock] Cannot watch keyboard locks:', e);
        }
    }

    // Screen recording / sharing, microphone and camera, read from the
    // indicators the shell already keeps in the quick settings.
    _watchPrivacy() {
        this._privacyState = {};
        const scan = () => {
            const root = Main.panel.statusArea.quickSettings?._indicators;
            const state = {rec: false, mic: false, cam: false};
            const walk = actor => {
                if (!actor?.visible)
                    return;
                if (actor instanceof St.Icon) {
                    const names = `${(actor.gicon?.get_names?.() ?? []).join(' ')} ${actor.icon_name ?? ''}`.toLowerCase();
                    if (/screen-?(recording|sharing)|record|screencast/.test(names))
                        state.rec = true;
                    if (names.includes('microphone') && !/muted|disabled/.test(names))
                        state.mic = true;
                    if (/camera|webcam/.test(names))
                        state.cam = true;
                }
                actor.get_children?.().forEach(walk);
            };
            // Recording/sharing lives in its own indicator, which also keeps its own icon.
            root?.get_children().forEach(walk);
            return state;
        };
        this._privacyTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT_IDLE, 2, () => {
            const enabled = this._settings.get_boolean('island-show-privacy');
            const state = enabled ? scan() : {};
            if (['rec', 'mic', 'cam'].some(k => Boolean(state[k]) !== Boolean(this._privacyState[k]))) {
                this._privacyState = state;
                this._islands.forEach(island => island.setPrivacy(state));
            }
            return GLib.SOURCE_CONTINUE;
        });
    }

    // The shell's own stop button lives in the top bar, which may be hidden.
    _watchRecording() {
        const ui = Main.screenshotUI;
        if (!ui)
            return;
        const sync = () => {
            const active = Boolean(ui.screencast_in_progress);
            if (active && !this._recTimer) {
                this._recStart = GLib.get_monotonic_time();
                const tick = () => {
                    const total = Math.floor((GLib.get_monotonic_time() - this._recStart) / 1e6);
                    const text = `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
                    this._recText = text;
                    this._islands.forEach(island => island.setRecording(text));
                };
                tick();
                this._recTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
                    tick();
                    return GLib.SOURCE_CONTINUE;
                });
            } else if (!active && this._recTimer) {
                GLib.source_remove(this._recTimer);
                this._recTimer = 0;
                this._recText = null;
                this._islands.forEach(island => island.setRecording(null));
            }
        };
        this._recSignal = ui.connect('notify::screencast-in-progress', sync);
        this._recSync = sync;
        sync();
    }

    stopRecording() {
        try {
            Main.screenshotUI.stopScreencast();
        } catch (e) {
            console.error('[UbuntuTahoeDock] Cannot stop recording:', e);
        }
    }

    micMuted() {
        try {
            return Boolean(this._micMutedByUs && this._mixer?.get_default_source()?.is_muted);
        } catch (_e) {
            return false;
        }
    }

    toggleMic() {
        const source = this._mixer?.get_default_source();
        if (!source)
            return;
        const mute = !source.is_muted;
        source.change_is_muted(mute);
        this._micMutedByUs = mute;
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
            this._islands.forEach(island => island.setPrivacy(this._privacyState));
            return GLib.SOURCE_REMOVE;
        });
    }

    // Browser downloads: partial files growing in the Downloads folder.
    _watchDownloads() {
        const path = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DOWNLOAD);
        if (!path)
            return;
        this._downloads = new Map();
        this._dlDir = Gio.File.new_for_path(path);
        const partial = name => /\.(crdownload|part|download|opdownload|partial|aria2)$/i.test(name);
        const E = Gio.FileMonitorEvent;
        try {
            this._dlMonitor = this._dlDir.monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
        } catch (e) {
            console.error('[UbuntuTahoeDock] Cannot watch Downloads:', e);
            return;
        }
        const track = name => {
            if (!this._downloads.has(name))
                this._downloads.set(name, {size: 0, prev: 0, prevTime: GLib.get_monotonic_time(), last: GLib.get_monotonic_time()});
            this._startDownloadTimer();
        };
        this._dlSignal = this._dlMonitor.connect('changed', (_m, file, other, event) => {
            if (!this._settings.get_boolean('island-show-downloads'))
                return;
            const name = file.get_basename();
            if (event === E.RENAMED || event === E.MOVED) {
                const target = other?.get_basename();
                if (partial(name))
                    this._downloads.delete(name);
                if (target && partial(target))
                    track(target);
                else if (target && partial(name))
                    this._downloadDone(target, other);
            } else if (event === E.MOVED_IN || event === E.CREATED || event === E.CHANGED) {
                if (partial(name))
                    track(name);
            } else if (event === E.DELETED || event === E.MOVED_OUT) {
                this._downloads.delete(name);
            }
        });
    }

    _startDownloadTimer() {
        if (this._dlTimer)
            return;
        this._dlTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
            const now = GLib.get_monotonic_time();
            let bytes = 0;
            let speed = 0;
            for (const [name, item] of [...this._downloads]) {
                let size;
                try {
                    size = this._dlDir.get_child(name).query_info('standard::size', Gio.FileQueryInfoFlags.NONE, null).get_size();
                } catch (_e) {
                    this._downloads.delete(name);
                    continue;
                }
                if (size > item.prev) {
                    speed += (size - item.prev) / Math.max(0.2, (now - item.prevTime) / 1e6);
                    item.last = now;
                } else if (now - item.last > 20e6) {
                    this._downloads.delete(name);
                    continue;
                }
                item.prev = size;
                item.prevTime = now;
                bytes += size;
            }
            const info = this._downloads.size ? {count: this._downloads.size, bytes, speed} : null;
            this._downloadInfo = info;
            this._islands.forEach(island => island.setDownload(info));
            if (!info) {
                this._dlTimer = 0;
                return GLib.SOURCE_REMOVE;
            }
            return GLib.SOURCE_CONTINUE;
        });
    }

    _downloadDone(name, file) {
        const type = Gio.content_type_guess(name, null)[0];
        const icon = type ? Gio.content_type_get_icon(type) : Gio.ThemedIcon.new('folder-download-symbolic');
        this._primaryIsland()?.showNotice('Đã tải xong', name, icon, () => this.openDownloads(file));
    }

    openDownloads(file) {
        try {
            const target = file?.get_parent() ?? this._dlDir;
            Gio.AppInfo.launch_default_for_uri(target.get_uri(), null);
        } catch (e) {
            console.error('[UbuntuTahoeDock] Cannot open Downloads:', e);
        }
    }

    // Incoming calls (and meeting invites) get answer / decline buttons.
    _callButtons(source, notification, gicon) {
        const raw = (notification.actions ?? []).map(action => ({
            label: action.label ?? action.get_label?.() ?? '',
            run: () => (action.callback ? action.callback() : action.activate?.()),
        })).filter(a => a.label);
        const find = re => raw.find(a => re.test(a.label));
        const answer = find(/answer|accept|join|reply|trả lời|nghe|tham gia|chấp nhận/i);
        const decline = find(/decline|reject|ignore|dismiss|từ chối|bỏ qua|không/i);
        const name = notification.title || source.title;
        const buttons = [];
        buttons.push({
            label: answer?.label ?? 'Trả lời', color: 'rgba(48, 209, 88, 0.85)',
            callback: () => {
                try {
                    if (answer)
                        answer.run();
                    else
                        notification.activate();
                } catch (e) {
                    console.error('[UbuntuTahoeDock] Cannot answer:', e);
                }
                this._primaryIsland()?.showNotice('Đang trong cuộc gọi', name, gicon, null, 8000, [{
                    label: 'Tắt tiếng', callback: () => this.toggleMic(),
                }]);
            },
        });
        buttons.push({
            label: decline?.label ?? 'Từ chối', color: 'rgba(255, 69, 58, 0.85)',
            callback: () => {
                try {
                    if (decline)
                        decline.run();
                    else
                        notification.destroy();
                } catch (e) {
                    console.error('[UbuntuTahoeDock] Cannot decline:', e);
                }
            },
        });
        return buttons;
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
        this._watchBluetooth();
        this._watchStorage();
        this._watchUsb();
        this._watchKeys();
        this._watchPrivacy();
        this._watchDownloads();
        this._watchRecording();
        this._mixer = new Gvc.MixerControl({name: 'UbuntuTahoeDock Island'});
        this._mixer.open();
        this._watchWiredHeadphones();
        let lastState = null;
        let lastPercent = null;
        this._proxy(Gio.BusType.SYSTEM, 'org.freedesktop.UPower',
            '/org/freedesktop/UPower/devices/DisplayDevice', 'org.freedesktop.UPower.Device',
            (proxy, changed, initial) => {
                const state = proxy.get_cached_property('State')?.unpack();
                const island = this._primaryIsland();
                island?._updateBattery();
                const level = Math.round(proxy.get_cached_property('Percentage')?.unpack() ?? 100);
                // Low battery: warn once as the charge crosses 60%, 40%, 30% and 20%.
                if (!initial && state === 2 && lastPercent !== null) {
                    for (const threshold of [20, 30, 40, 60]) {
                        if (lastPercent > threshold && level <= threshold) {
                            this._notifyAll(threshold === 20 ? 'Pin rất yếu' : 'Pin yếu',
                                `Còn ${level}%, hãy cắm sạc`,
                                Gio.ThemedIcon.new('battery-caution-symbolic'), 'island-show-low-battery');
                            break;
                        }
                    }
                }
                // Charge reached the chosen level while the charger is plugged in.
                const plugged = state === 1 || state === 4 || state === 5;
                const full = this._settings.get_int('island-full-battery-level');
                if (!initial && plugged && lastPercent !== null && lastPercent < full && level >= full) {
                    this._notifyAll(full >= 100 ? 'Pin đã đầy' : `Pin đã đạt ${level}%`,
                        full >= 100 ? 'Có thể rút sạc' : 'Có thể rút sạc để bảo vệ pin',
                        Gio.ThemedIcon.new('battery-full-charged-symbolic'), 'island-show-full-battery');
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
                        Gio.ThemedIcon.new('battery-full-charging-symbolic'), 'island-show-charger');
                } else if (state === 2 && charging(lastState)) {
                    this._notifyAll('Đã rút sạc', `Pin ${percent}%`,
                        Gio.ThemedIcon.new('battery-good-symbolic'), 'island-show-charger');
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
                                    'network-wired-symbolic'), 'island-show-network');
                        } catch (e) {
                            console.error('[UbuntuTahoeDock] Cannot read connection:', e);
                        }
                    });
            });
    }

    _onNotification(source, notification) {
        if (!this._bannerSettings.get_boolean('show-banners') ||
            !this._settings.get_boolean('island-show-notifications') ||
            source.policy?.showBanners === false || notification.isTransient)
            return;
        const island = this._islands.find(i => i._index === Main.layoutManager.primaryIndex) ?? this._islands[0];
        const gicon = notification.gicon ?? source.icon ?? null;
        const text = `${notification.title ?? ''} ${notification.body ?? ''}`;
        const isCall = this._settings.get_boolean('island-show-calls') &&
            /(cuộc gọi|gọi đến|đang gọi|gọi video|gọi thoại|incoming (video |voice |audio )?call|is calling|calling you|ringing|đổ chuông)/i.test(text) &&
            !/(nhỡ|missed)/i.test(text);
        if (isCall) {
            island?.showNotice(notification.title || source.title, notification.body, gicon, null, 30000,
                this._callButtons(source, notification, gicon));
            return;
        }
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
        this._islands.forEach(island => {
            island.setPrivacy(this._privacyState);
            island.setDownload(this._downloadInfo ?? null);
            if (this._recText)
                island.setRecording(this._recText);
        });
    }

    destroy() {
        this._destroyed = true;
        if (this._timerSource)
            GLib.source_remove(this._timerSource);
        this._timerSource = 0;
        for (const [proxy, id] of this._proxies ?? [])
            proxy.disconnect(id);
        this._proxies = [];
        if (this._btSubscription)
            Gio.DBus.system.signal_unsubscribe(this._btSubscription);
        if (this._udevSignal)
            this._udev.disconnect(this._udevSignal);
        this._udev = null;
        if (this._mountSignal)
            this._volumeMonitor.disconnect(this._mountSignal);
        if (this._keymapSignal)
            this._keymap.disconnect(this._keymapSignal);
        if (this._privacyTimer)
            GLib.source_remove(this._privacyTimer);
        if (this._dlTimer)
            GLib.source_remove(this._dlTimer);
        if (this._recSignal)
            Main.screenshotUI.disconnect(this._recSignal);
        if (this._recTimer)
            GLib.source_remove(this._recTimer);
        this._recTimer = 0;
        if (this._dlSignal)
            this._dlMonitor.disconnect(this._dlSignal);
        this._dlMonitor?.cancel();
        if (this._wiredSink && this._wiredPortId)
            this._wiredSink.disconnect(this._wiredPortId);
        this._wiredSink = null;
        if (this._mixer) {
            this._mixer.disconnect(this._mixerStateId);
            this._mixer.disconnect(this._mixerSinkId);
        }
        this._mixer?.close();
        this._mixer = null;
        Main.layoutManager.disconnect(this._monitorsSignal);
        this._osdInjection?.clear();
        if (this._bannerBin) {
            if (this._bannerOpacitySignal)
                this._bannerBin.disconnect(this._bannerOpacitySignal);
            this._bannerBin.remove_clip();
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

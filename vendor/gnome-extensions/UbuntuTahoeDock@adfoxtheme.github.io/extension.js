// -*- mode: js; js-indent-level: 4; indent-tabs-mode: nil -*-

import {DockManager} from './docking.js';
import {Extension} from './dependencies/shell/extensions/extension.js';
import {HiddenPanel} from './hiddenPanel.js';
import {IslandManager} from './dynamicIsland.js';

export let dockManager;

export default class UbuntuTahoeDockExtension extends Extension.Extension {
    enable() {
        console.log('[UbuntuTahoeDock] Enabling macOS Tahoe Dock...');
        if (!dockManager) {
            try {
                this._layoutSettings = this.getSettings();
                this._layoutSignals = ['hide-top-bar', 'dynamic-island'].map(key =>
                    this._layoutSettings.connect(`changed::${key}`, () => this._syncLayout()));
                this._syncLayout();
                dockManager = new DockManager(this);
            } catch (e) {
                this._clearLayout();
                console.error('[UbuntuTahoeDock] Error initializing DockManager:', e);
            }
        }
    }

    disable() {
        console.log('[UbuntuTahoeDock] Disabling macOS Tahoe Dock...');
        try {
            dockManager?.destroy();
            dockManager = null;
        } catch (e) {
            console.error('[UbuntuTahoeDock] Failed to destroy dockManager:', e);
        } finally {
            this._clearLayout();
        }
    }

    _syncLayout() {
        if (this._layoutSettings.get_boolean('hide-top-bar')) {
            this._hiddenPanel ??= new HiddenPanel();
        } else if (this._hiddenPanel) {
            this._hiddenPanel.destroy();
            this._hiddenPanel = null;
        }

        if (this._layoutSettings.get_boolean('dynamic-island')) {
            this._island ??= new IslandManager(this._layoutSettings);
        } else if (this._island) {
            this._island.destroy();
            this._island = null;
        }
    }

    _clearLayout() {
        this._layoutSignals?.forEach(id => this._layoutSettings.disconnect(id));
        this._layoutSignals = null;
        this._island?.destroy();
        this._island = null;
        this._hiddenPanel?.destroy();
        this._hiddenPanel = null;
        this._layoutSettings = null;
    }
}

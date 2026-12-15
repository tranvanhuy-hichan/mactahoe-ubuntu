import { Main } from './dependencies/shell/ui.js';

export class HiddenPanel {
    constructor() {
        const {layoutManager} = Main;
        this._panel = layoutManager.panelBox;
        layoutManager.untrackChrome(this._panel);
        this._panel.hide();
    }

    destroy() {
        this._panel.show();
        Main.layoutManager.trackChrome(this._panel, {affectsStruts: true, trackFullscreen: true});
    }
}

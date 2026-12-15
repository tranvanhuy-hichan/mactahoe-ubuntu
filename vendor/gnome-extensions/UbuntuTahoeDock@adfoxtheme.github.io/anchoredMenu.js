import { St } from './dependencies/gi.js';

export class AnchoredMenu {
    constructor(onStateChanged) {
        this._onStateChanged = onStateChanged;
    }

    toggle(menu, anchor, side) {
        if (!menu)
            return;
        if (menu.isOpen && menu.sourceActor === anchor) {
            menu.close();
            return;
        }

        this.close();
        if (menu.isOpen)
            menu.close();

        this._menu = menu;
        const {sourceActor, focusActor, _arrowAlignment: arrowAlignment, _boxPointer: pointer} = menu;
        const sourceAlignment = pointer?._sourceAlignment ?? 0.5;
        menu.sourceActor = menu.focusActor = anchor;
        menu._arrowAlignment = 0.5;
        menu.setSourceAlignment(0.5);
        pointer?.updateArrowSide?.(side);

        let wasOpen = false;
        const restoreAnchor = () => {
            menu.disconnect(signal);
            menu.sourceActor = sourceActor;
            menu.focusActor = focusActor;
            menu._arrowAlignment = arrowAlignment;
            menu.setSourceAlignment(sourceAlignment);
            pointer?.updateArrowSide?.(menu._arrowSide ?? St.Side.TOP);
            anchor.remove_style_pseudo_class('checked');
            this._menu = null;
            if (wasOpen)
                this._onStateChanged?.(menu, false);
        };
        const signal = menu.connect('open-state-changed', (_menu, open) => {
            if (open) {
                wasOpen = true;
                anchor.add_style_pseudo_class('checked');
                this._onStateChanged?.(menu, true);
            } else {
                restoreAnchor();
            }
        });
        menu.open();
        if (!menu.isOpen && this._menu === menu)
            restoreAnchor();
    }

    close() {
        this._menu?.close();
    }
}

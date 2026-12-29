// A menu that moves the focus with the pointer too: the frame of the focused row is for the keyboard alone, so the menu
// is told what was used last. Spread `trigger` on what opens it and `menu` on its content (class ib-menu-desc).
import {useState} from "react";

export function useMenuKeys() {
    const [keys, setKeys] = useState(false);
    const key = () => setKeys(true), pointer = () => setKeys(false);
    return {
        trigger: {onKeyDown: key, onPointerDown: pointer},
        menu: {"data-keys": keys || undefined, onKeyDown: key, onPointerMove: pointer},
    };
}

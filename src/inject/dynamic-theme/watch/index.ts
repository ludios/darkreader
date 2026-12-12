import type {StyleElement} from '../style-manager';

import {stopWatchingForStylePositions, stopWatchingForStylePositionsInShadowRoot, watchForStylePositions} from './style-position';

interface ChangedStyles {
    created: StyleElement[];
    updated: StyleElement[];
    removed: StyleElement[];
    moved: StyleElement[];
}

export function watchForStyleChanges(
    currentStyles: StyleElement[],
    update: (styles: ChangedStyles) => void,
    shadowRootDiscovered: (root: ShadowRoot) => void,
    nodesRemoved: () => void,
): void {
    watchForStylePositions(currentStyles, update, shadowRootDiscovered, nodesRemoved);
}

export function stopWatchingForStyleChanges(): void {
    stopWatchingForStylePositions();
}

export function stopWatchingForStyleChangesInShadowRoot(root: ShadowRoot): void {
    stopWatchingForStylePositionsInShadowRoot(root);
}

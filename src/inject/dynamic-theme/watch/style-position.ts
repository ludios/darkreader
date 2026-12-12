import {forEach, push} from '../../../utils/array';
import type {ElementsTreeOperations} from '../../utils/dom';
import {iterateShadowHosts, createOptimizedTreeObserver, addDOMReadyListener} from '../../utils/dom';
import {checkImageSelectors, hasImageSelectorsToCheck} from '../modify-css';
import type {StyleElement} from '../style-manager';
import {shouldManageStyle, getManageableStyles} from '../style-manager';

import {collectUndefinedElements, handleIsDefined, isCustomElement, recordUndefinedElement, unsubscribeFromDefineCustomElements, watchWhenCustomElementsDefined} from './custom-elements';

const observers = new Map<Node, Array<{disconnect(): void}>>();
let observedRoots: WeakSet<Node>;
let handledShadowHosts: WeakSet<Node>;

interface ChangedStyles {
    created: StyleElement[];
    updated: StyleElement[];
    removed: StyleElement[];
    moved: StyleElement[];
}

// Searching the parent of added siblings once instead of each sibling saves
// about as much as searching this many other elements of the parent costs
const SIBLING_SEARCH_COST_IN_ELEMENTS = 32;

function hasMoreElementsThan(root: Node, count: number) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    for (let i = 0; i <= count; i++) {
        if (!walker.nextNode()) {
            return false;
        }
    }
    return true;
}

function checkImageSelectorsOfAdditions(additions: Set<Element>) {
    const additionsByParent = new Map<Element | Document | ShadowRoot, Element[]>();
    additions.forEach((node) => {
        // Could have been removed while handling the same mutations
        if (!node.isConnected) {
            return;
        }
        const parent = node.parentNode as Element | Document | ShadowRoot;
        if (additionsByParent.has(parent)) {
            additionsByParent.get(parent)!.push(node);
        } else {
            additionsByParent.set(parent, [node]);
        }
    });
    // The parent is searched only when it has little other content,
    // so that the work depends on the size of the additions, not of the existing tree
    additionsByParent.forEach((nodes, parent) => {
        if (nodes.length > 1) {
            const addedCount = nodes.reduce((count, node) => count + 1 + node.getElementsByTagName('*').length, 0);
            if (!hasMoreElementsThan(parent, addedCount + SIBLING_SEARCH_COST_IN_ELEMENTS * (nodes.length - 1))) {
                checkImageSelectors(parent);
                return;
            }
        }
        nodes.forEach((node) => checkImageSelectors(node));
        // The additions can make the parent match too, e.g. `.list:has(.item)`
        if (parent instanceof Element) {
            checkImageSelectors(parent, false);
        }
    });
}

export function watchForStylePositions(
    currentStyles: StyleElement[],
    update: (styles: ChangedStyles) => void,
    shadowRootDiscovered: (root: ShadowRoot) => void,
    nodesRemoved: () => void,
): void {
    stopWatchingForStylePositions();

    const prevStylesByRoot = new WeakMap<Node, Set<StyleElement>>();
    const getPrevStyles = (root: Node) => {
        if (!prevStylesByRoot.has(root)) {
            prevStylesByRoot.set(root, new Set());
        }
        return prevStylesByRoot.get(root)!;
    };
    currentStyles.forEach((node) => {
        let root: Node | null = node;
        while ((root = root.parentNode)) {
            if (root === document || root.nodeType === Node.DOCUMENT_FRAGMENT_NODE) {
                const prevStyles = getPrevStyles(root);
                prevStyles.add(node);
                break;
            }
        }
    });
    const prevStyleSiblings = new WeakMap<Element, Element>();
    const nextStyleSiblings = new WeakMap<Element, Element>();

    function saveStylePosition(style: StyleElement) {
        prevStyleSiblings.set(style, style.previousElementSibling!);
        nextStyleSiblings.set(style, style.nextElementSibling!);
    }

    function forgetStylePosition(style: StyleElement) {
        prevStyleSiblings.delete(style);
        nextStyleSiblings.delete(style);
    }

    function didStylePositionChange(style: StyleElement) {
        return (
            style.previousElementSibling !== prevStyleSiblings.get(style) ||
            style.nextElementSibling !== nextStyleSiblings.get(style)
        );
    }

    currentStyles.forEach(saveStylePosition);

    function handleStyleOperations(root: Document | ShadowRoot, operations: {createdStyles: Set<StyleElement>; movedStyles: Set<StyleElement>; removedStyles: Set<StyleElement>}) {
        const {createdStyles, removedStyles, movedStyles} = operations;

        createdStyles.forEach((s) => {
            if (removedStyles.has(s)) {
                if (s.isConnected) {
                    removedStyles.delete(s);
                } else {
                    createdStyles.delete(s);
                }
            }
        });
        movedStyles.forEach((s) => {
            if (createdStyles.has(s)) {
                createdStyles.delete(s);
            }
            if (removedStyles.has(s)) {
                if (s.isConnected) {
                    removedStyles.delete(s);
                } else {
                    movedStyles.delete(s);
                }
            }
        });

        createdStyles.forEach((s) => saveStylePosition(s));
        movedStyles.forEach((s) => saveStylePosition(s));
        removedStyles.forEach((s) => forgetStylePosition(s));

        const prevStyles = getPrevStyles(root);
        createdStyles.forEach((s) => prevStyles.add(s));
        removedStyles.forEach((s) => prevStyles.delete(s));

        if (createdStyles.size + removedStyles.size + movedStyles.size > 0) {
            update({
                created: Array.from(createdStyles),
                removed: Array.from(removedStyles),
                moved: Array.from(movedStyles),
                updated: [],
            });
        }
    }

    function handleMinorTreeMutations(root: Document | ShadowRoot, {additions, moves, deletions}: ElementsTreeOperations) {
        const createdStyles = new Set<StyleElement>();
        const removedStyles = new Set<StyleElement>();
        const movedStyles = new Set<StyleElement>();

        additions.forEach((node) => getManageableStyles(node).forEach((style) => createdStyles.add(style)));
        deletions.forEach((node) => getManageableStyles(node).forEach((style) => removedStyles.add(style)));
        moves.forEach((node) => getManageableStyles(node).forEach((style) => movedStyles.add(style)));

        handleStyleOperations(root, {createdStyles, removedStyles, movedStyles});
        if (deletions.size > 0) {
            nodesRemoved();
        }

        const potentialHosts = new Set<Element>();
        additions.forEach((n) => {
            if (n.parentElement) {
                potentialHosts.add(n.parentElement);
            }
            if (n.previousElementSibling) {
                potentialHosts.add(n.previousElementSibling);
            }

            deepObserve(n);
            collectUndefinedElements(n);
        });
        potentialHosts.forEach((el) => {
            if (el.shadowRoot && !observedRoots.has(el)) {
                // Some shadow roots could be created using templates
                subscribeForShadowRootChanges(el);
                deepObserve(el.shadowRoot);
            }
        });

        // Firefox occasionally fails to reflect existence of a node in both CSS's view of the DOM (':not(:defined)'),
        // and in DOM walker's view of the DOM. So instead we also check these mutations just in case.
        // In practice, at least one place reflects appearance of the node.
        // URL for testing: https://chromestatus.com/roadmap
        additions.forEach((node) => isCustomElement(node) && recordUndefinedElement(node));

        if (hasImageSelectorsToCheck()) {
            checkImageSelectorsOfAdditions(additions);
        }
    }

    function handleHugeTreeMutations(root: Document | ShadowRoot) {
        const styles = new Set(getManageableStyles(root));

        const createdStyles = new Set<StyleElement>();
        const removedStyles = new Set<StyleElement>();
        const movedStyles = new Set<StyleElement>();
        const prevStyles = getPrevStyles(root);
        styles.forEach((s) => {
            if (!prevStyles.has(s)) {
                createdStyles.add(s);
            }
        });
        prevStyles.forEach((s) => {
            if (!styles.has(s)) {
                removedStyles.add(s);
            }
        });
        styles.forEach((s) => {
            if (!createdStyles.has(s) && !removedStyles.has(s) && didStylePositionChange(s)) {
                movedStyles.add(s);
            }
        });

        handleStyleOperations(root, {createdStyles, removedStyles, movedStyles});
        nodesRemoved();

        deepObserve(root);
        collectUndefinedElements(root);

        checkImageSelectors(root);
    }

    function handleAttributeMutations(mutations: MutationRecord[]) {
        const updatedStyles = new Set<StyleElement>();
        const removedStyles = new Set<StyleElement>();
        mutations.forEach((m) => {
            const {target} = m;
            if (target.isConnected) {
                if (shouldManageStyle(target)) {
                    updatedStyles.add(target as StyleElement);
                } else if (target instanceof HTMLLinkElement || target instanceof HTMLStyleElement || target instanceof SVGStyleElement) {
                    // It may have been managed before the change, e.g. a link that got disabled
                    removedStyles.add(target as StyleElement);
                }
            }
        });
        if (updatedStyles.size + removedStyles.size > 0) {
            update({
                updated: Array.from(updatedStyles),
                created: [],
                removed: Array.from(removedStyles),
                moved: [],
            });
        }
    }

    function observe(root: Document | ShadowRoot) {
        if (observedRoots.has(root)) {
            return;
        }
        const treeObserver = createOptimizedTreeObserver(root, {
            onMinorMutations: handleMinorTreeMutations,
            onHugeMutations: handleHugeTreeMutations,
        });
        const attrObserver = new MutationObserver(handleAttributeMutations);
        attrObserver.observe(root, {attributeFilter: ['rel', 'disabled', 'media', 'href'], subtree: true});
        observers.set(root, [treeObserver, attrObserver]);
        observedRoots.add(root);
    }

    function subscribeForShadowRootChanges(node: Element) {
        const {shadowRoot} = node;
        if (shadowRoot == null || observedRoots.has(shadowRoot)) {
            return;
        }
        observe(shadowRoot);
        shadowRootDiscovered(shadowRoot);
    }

    function deepObserve(node: Node) {
        iterateShadowHosts(node, subscribeForShadowRootChanges);
    }

    observe(document);
    deepObserve(document.documentElement);

    watchWhenCustomElementsDefined((hosts) => {
        hosts = hosts.filter((node) => !handledShadowHosts.has(node));
        const newStyles: StyleElement[] = [];
        hosts.forEach((host) => push(newStyles, getManageableStyles(host.shadowRoot)));
        update({created: newStyles, updated: [], removed: [], moved: []});
        hosts.forEach((host) => {
            const {shadowRoot} = host;
            if (shadowRoot == null) {
                return;
            }
            subscribeForShadowRootChanges(host);
            deepObserve(shadowRoot);
            collectUndefinedElements(shadowRoot);
        });
        hosts.forEach((node) => handledShadowHosts.add(node));
    });
    document.addEventListener('__darkreader__isDefined', handleIsDefined as EventListener);
    collectUndefinedElements(document);

    addDOMReadyListener(() => {
        // Some shadow roots could be created using templates
        forEach(document.body.children, (el) => {
            if (el.shadowRoot && !observedRoots.has(el)) {
                subscribeForShadowRootChanges(el);
                deepObserve(el.shadowRoot);
            }
        });
    });
}

function resetObservers() {
    observers.forEach((rootObservers) => rootObservers.forEach((o) => o.disconnect()));
    observers.clear();
    observedRoots = new WeakSet();
    handledShadowHosts = new WeakSet();
}

export function stopWatchingForStylePositionsInShadowRoot(root: ShadowRoot): void {
    observers.get(root)?.forEach((o) => o.disconnect());
    observers.delete(root);
    // Allows to discover the shadow root again if it gets reattached
    observedRoots?.delete(root);
}

export function stopWatchingForStylePositions(): void {
    resetObservers();
    unsubscribeFromDefineCustomElements();
}

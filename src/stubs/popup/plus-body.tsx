import {m} from 'malevic';

export function PlusBody(): Malevic.Child {
    return <body></body>;
}

export function shouldUseAltUI() {
    return false;
}

export function initAltUI(): Promise<void> {
    return new Promise((resolve) => resolve());
}

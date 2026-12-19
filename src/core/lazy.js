// Lazy dependencies belong to their host object, not to expression strings.
const dependencies = new WeakMap();

export function defineLazy(owner, property, load) {
    if (typeof load !== "function") throw new TypeError("Expected a lazy resolver");
    let properties = dependencies.get(owner);
    if (!properties) dependencies.set(owner, properties = new Map());
    properties.set(property, { load, pending: undefined });
}

export function resolveLazy(owner, property) {
    if (owner == null || property in Object(owner)) return;
    const dependency = dependencies.get(owner)?.get(property);
    if (!dependency) return;
    if (!dependency.pending) {
        dependency.pending = Promise.resolve().then(() => {
            if (property in Object(owner)) return owner[property];
            return dependency.load.call(owner);
        }).then(value => {
            if (!(property in Object(owner))) owner[property] = value;
            return owner[property];
        }).finally(() => {
            dependency.pending = undefined;
        });
    }
    return dependency.pending;
}

// Normalize expression names while preserving native property descriptors.
export function getGlobalScope(globals) {
    const scope = {};
    for (const [name, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(globals))) {
        Object.defineProperty(scope, name.startsWith("$") ? name : "$" + name, descriptor);
    }
    return scope;
}

// Convert global property descriptors without evaluating getters at registration time.
export function getGlobalOperators(globals) {
    const operators = new Map();
    for (const [name, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(globals))) {
        operators.set(name, descriptor.get
            ? function (...args) {
                const value = descriptor.get.call(this);
                return typeof value === "function" ? value.apply(this, args) : value;
            }
            : descriptor.value);
    }
    return operators;
}

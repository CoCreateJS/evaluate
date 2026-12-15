// Register expression definitions in one pass without invoking getters.
export function registerOperators(definitions, scope, operators, names) {
    for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(definitions))) {
        const name = key.startsWith("$") ? key : "$" + key;
        Object.defineProperty(scope, name, descriptor);
        operators.set(name, descriptor.get
            ? function (...args) {
                const value = descriptor.get.call(this);
                return typeof value === "function" ? value.apply(this, args) : value;
            }
            : descriptor.value);
        names?.add(name);
    }
}

/**
 * An object type whose every key it declares is one its value holds: an optional key, or an index signature, names
 * keys a value may lack, so `false` would narrow away a key the type names.
 */
type DeclaredKeys<O> = string extends keyof O ? never : number extends keyof O ? never : { [K in keyof O]-?: unknown };

/**
 * A predicate TypeScript cannot infer from `Object.hasOwn`, for an object literal typed as itself: a class's methods,
 * or own keys a wider value's assignment adds, would part the object's own keys from its type's.
 */
export function ownKeyOf<O extends DeclaredKeys<O>>(object: O, key: PropertyKey): key is keyof O {
  return Object.hasOwn(object, key);
}

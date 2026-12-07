// A value from the network can hold quotes or brackets: escape it before building an attribute selector, or querySelector throws
export const selId = id => String(id).replace(/[\\"]/g, '\\$&').replace(/\n/g, '\\a ');

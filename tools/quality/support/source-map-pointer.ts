// A source map is the whole source, and a pointer to one is an invitation to
// look for it. The store filters them out; this reads what is actually there.
// A pointer is a comment that ends its line. The words alone are none: a
// compiler that can write such pointers has them among its texts.
export const SOURCE_MAP_POINTER = /(?:\/\/|\/\*)[#@]\s*sourceMappingURL=[^\s'"`]+\s*(?:\*\/)?\s*$/m

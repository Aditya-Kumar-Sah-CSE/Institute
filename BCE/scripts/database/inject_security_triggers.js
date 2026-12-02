// Deprecated legacy utility. It replaced the profile security trigger with an
// obsolete implementation and could undo current hardening. Use the versioned
// staging migration instead.
console.error('This utility is disabled. Apply the reviewed staging migration through the versioned migration runner.');
process.exitCode = 1;
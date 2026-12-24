/** The project a session is about, for lists that go by project: `project` is the folder it works in, which may be a copy of that made for it (`copies.tsx`). */
export const projectOf = (one: { readonly project: string; readonly belongs?: string | undefined; readonly copy?: { readonly of: string } | undefined }): string => one.belongs ?? one.copy?.of ?? one.project;

export type TaskSpace = { owner_id: string; name: string; own: boolean; can_edit: boolean; tags: string[]; edit_tags?: string[] };
export type TaskSpaceContext = { spaces: TaskSpace[] };

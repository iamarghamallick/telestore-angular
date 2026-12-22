export interface Folder {
    id: string,
    userId: string,
    starred?: boolean | null,
    lastOpenedAt?: string | null,
    name: string,
    parentFolderId: string | null,
    createdAt: string,
    updatedAt: string
};

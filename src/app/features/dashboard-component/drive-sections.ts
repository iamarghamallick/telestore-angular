export const driveSections = [
  { id: 'home', name: 'Home', icon: 'heroHome' },
  { id: 'my-drive', name: 'My Drive', icon: 'heroFolder' },
  { id: 'shared', name: 'Shared with me', icon: 'heroUsers' },
  { id: 'recent', name: 'Recent', icon: 'heroClock' },
  { id: 'starred', name: 'Starred', icon: 'heroStar' },
  { id: 'trash', name: 'Trash', icon: 'heroTrash' },
  { id: 'storage', name: 'Storage', icon: 'heroCloud' },
] as const;

export type DriveSection = (typeof driveSections)[number]['id'];

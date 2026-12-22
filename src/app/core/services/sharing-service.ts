import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../environments/environment';
import { MediaType } from '../../shared/models/media';

export type ShareRole = 'VIEWER' | 'EDITOR';
export interface ShareTarget {
  id: string;
  kind: 'file' | 'folder';
  name: string;
}
export interface Person {
  userId: string;
  email: string;
  role: ShareRole;
  sharedAt: string;
}
export interface Sharing {
  people: Person[];
  link: { token: string; role: ShareRole } | null;
}
export interface SharedItem extends ShareTarget {
  starred?: boolean;
  lastOpenedAt?: string | null;
  owner: string;
  role: ShareRole;
  sharedAt: string | null;
  updatedAt: string | null;
  size: number | null;
  extension: string | null;
  mediaType: MediaType | null;
  mimeType: string | null;
}
export interface SharedListing {
  current: SharedItem | null;
  items: SharedItem[];
}

@Injectable({ providedIn: 'root' })
export class SharingService {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiBaseUrl + '/api';
  private readonly shared = this.base + '/shared';

  private settingsPath(target: ShareTarget) {
    return this.base + '/shares/' + target.kind + '/' + encodeURIComponent(target.id);
  }
  settings(target: ShareTarget) {
    return this.http.get<Sharing>(this.settingsPath(target));
  }
  grant(target: ShareTarget, email: string, role: ShareRole, notifyPeople: boolean) {
    return this.http.put<{ sharing: Sharing; notificationFailed: boolean }>(
      this.settingsPath(target) + '/people',
      { email, role, notifyPeople },
    );
  }
  revoke(target: ShareTarget, person: Person) {
    return this.http.delete<Sharing>(
      this.settingsPath(target) + '/people/' + encodeURIComponent(person.userId),
    );
  }
  link(target: ShareTarget, role: ShareRole | null) {
    const path = this.settingsPath(target) + '/link';
    return role ? this.http.put<Sharing>(path, { role }) : this.http.delete<Sharing>(path);
  }

  private headers(token: string | null): Record<string, string> {
    return token ? { 'X-Share-Link': token } : {};
  }

  list(token: string | null, folderId?: string, library?: 'starred' | 'recent' | null) {
    if (token !== null)
      return this.http.get<SharedListing>(this.shared + '/public', {
        headers: this.headers(token),
        params: folderId ? { folder: folderId } : {},
      });
    if (library && !folderId) {
      return this.http.get<SharedListing>(this.base + '/library/' + library + '/shared');
    }
    return this.http.get<SharedListing>(
      this.shared + (folderId ? '/folders/' + encodeURIComponent(folderId) : ''),
    );
  }

  download(id: string, token: string | null) {
    const path =
      this.shared + (token ? '/public/' : '/files/') + encodeURIComponent(id) + '/download';
    return this.http.get(path, { headers: this.headers(token), responseType: 'blob' });
  }

  rename(item: ShareTarget, name: string, token: string | null) {
    return this.http.patch<void>(
      this.shared + '/' + item.kind + '/' + encodeURIComponent(item.id),
      { name },
      { headers: this.headers(token) },
    );
  }

  create(parent: ShareTarget, name: string, token: string | null) {
    return this.http.post<void>(
      this.shared + '/folder/' + encodeURIComponent(parent.id) + '/children',
      { name },
      { headers: this.headers(token) },
    );
  }

  upload(target: ShareTarget, file: File, token: string | null) {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<void>(
      this.shared + '/' + target.kind + '/' + encodeURIComponent(target.id) + '/upload',
      body,
      { headers: this.headers(token) },
    );
  }
}

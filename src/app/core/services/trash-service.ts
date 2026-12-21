import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../environments/environment';

export interface TrashEntry {
  id: string;
  kind: 'file' | 'folder';
  name: string;
  parentId: string | null;
  size: number | null;
  deletedAt: string;
  expiresAt: string;
}

export interface Restored {
  name: string;
  parentId: string | null;
}

@Injectable({ providedIn: 'root' })
export class TrashService {
  private readonly http = inject(HttpClient);
  private readonly url = environment.apiBaseUrl + '/api/trash';

  list() {
    return this.http.get<TrashEntry[]>(this.url);
  }

  // These are deletion IDs, never live drive item IDs.
  restore(id: string) {
    return this.http.post<Restored>(this.url + '/' + encodeURIComponent(id) + '/restore', null);
  }

  deleteForever(id: string) {
    return this.http.delete<void>(this.url + '/' + encodeURIComponent(id));
  }
}

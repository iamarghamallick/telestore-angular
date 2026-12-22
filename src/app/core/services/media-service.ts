import { HttpClient, HttpEvent, HttpParams } from "@angular/common/http";
import { inject, Service } from "@angular/core";
import { environment } from "../../../environments/environment";
import { Observable } from "rxjs";
import { Media, MediaSortField, MediaType, SortDirection } from "../../shared/models/media";
import { MediaPage } from "../../shared/models/media-page";

@Service()
export class MediaService {
    private http = inject(HttpClient);
    private baseUrl = environment.apiBaseUrl;

    upload(file: File, folderId: string | null): Observable<HttpEvent<Media>> {
        const formData = new FormData();

        formData.append("file", file);
        if (folderId !== null) {
            formData.append('folderId', folderId);
        }

        return this.http.post<Media>(
            `${this.baseUrl}/api/media/upload`,
            formData,
            {
                reportUploadProgress: true,
                observe: "events"
            }
        );
    }

    getMedia(
        page: number = 0,
        size: number = 20,
        folderId?: string
    ): Observable<MediaPage> {

        let params = new HttpParams()
            .set('page', page)
            .set('size', size)
            .set('sortBy', 'createdAt')
            .set('sortDir', 'desc');

        if (folderId) {
            params = params.set('folderId', folderId);
        } else {
            params = params.set('allFolders', true);
        }

        return this.http.get<MediaPage>(
            `${this.baseUrl}/api/media`,
            { params }
        );
    }

    search(options: {
        q?: string;
        type?: MediaType | '';
        folderId?: string | null;
        allFolders?: boolean;
        library?: 'starred' | 'recent';
        page?: number;
        size?: number;
        sortBy?: MediaSortField;
        sortDir?: SortDirection;
    }): Observable<MediaPage> {

        let params = new HttpParams()
            .set('page', options.page ?? 0)
            .set('size', options.size ?? 20)
            .set('sortBy', options.sortBy ?? 'createdAt')
            .set('sortDir', options.sortDir ?? 'desc');

        if (options.library) {
            params = params.set('library', options.library);
        }
        if (options.q) {
            params = params.set('q', options.q);
        }
        if (options.type) {
            params = params.set('type', options.type);
        }
        if (options.folderId) {
            params = params.set('folderId', options.folderId);
        } else if (options.allFolders) {
            params = params.set('allFolders', true);
        }

        return this.http.get<MediaPage>(
            `${this.baseUrl}/api/media`,
            { params }
        );
    }

    update(
        id: string,
        changes: Partial<{ filename: string; folderId: string | null }>
    ): Observable<Media> {

        return this.http.patch<Media>(
            `${this.baseUrl}/api/media/${id}`,
            changes
        );
    }

    moveToTrash(id: string): Observable<void> {
        return this.http.post<void>(`${this.baseUrl}/api/media/${id}/trash`, null);
    }

    download(id: string): Observable<Blob> {

        return this.http.get(
            `${this.baseUrl}/api/media/${id}/download`,
            {
                responseType: 'blob'
            }
        );
    }
}

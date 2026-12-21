# TelestoreAngular

## Sharing

Deploy the matching Spring Boot server before updating the dashboard. Each file or folder starts restricted. Open its menu and select **Share** to add a verified TeleStore account by email. You can change its role, remove the grant or send an email notification using the configured Gmail, Brevo or Resend provider.

**Shared with me** lists direct shares. Folder access includes current descendants. A direct grant and access through a parent can coexist. The higher permission applies. Removing a direct grant leaves parent access intact. Moving an item out of a shared folder removes its inherited access. Moving an item to Trash suspends sharing until it is restored.

| Permission | Available actions |
| --- | --- |
| Viewer | Browse folders, preview supported media and download files |
| Editor | Viewer actions plus rename, replace file contents, create subfolders and upload files into shared folders |
| Owner | Manage sharing, move items and control deletion |

To create a link, choose **Anyone with the link**, select a role and use **Copy link**. Anyone holding the link can read the shared content. Changes require a signed-in editor. Setting the item back to **Restricted** disables the current link. Enabling sharing again creates a new link. A public link never grants access to the rest of the owner's drive.

The frontend serves links at `/share#<token>`. Keep the SPA fallback enabled for `/share` and allow the `X-Share-Link` request header through any reverse proxy. Use HTTPS and keep sharing tokens private. The server stores the permissions and link with the item in MongoDB and creates indexes on the link and recipient IDs at startup.

## Trash

Deploy the matching TeleStore Spring Boot backend before updating the dashboard. It uses MongoDB transactions for changes to the drive. Configure a replica set or sharded cluster and allow the database user to create indexes. A standalone MongoDB server cannot run these transactions.

- The dashboard sends `POST /api/media/{id}/trash` or `POST /api/folder/{id}/trash`. Older servers that lack these routes fail safely. The new backend also treats the original file and folder DELETE routes as moves to Trash.
- `GET /api/trash` lists the signed-in user's recoverable items. A folder and its active descendants share a deletion ID. Items trashed earlier retain their own deletion IDs and deadlines.
- `POST /api/trash/{deletionId}/restore` restores the original location or uses My Drive when the parent is unavailable. Folder name conflicts get a “(restored)” suffix. `DELETE /api/trash/{deletionId}` permanently removes that deletion from TeleStore.
- Recovery closes 30 days after deletion. MongoDB [TTL indexes](https://www.mongodb.com/docs/manual/core/index-ttl/) remove expired records asynchronously, even if the web app is closed. The server rejects late restores while cleanup is pending.
- Telegram storage has separate retention rules. Manual deletion attempts to remove eligible messages after the database commit. The [Telegram Bot API](https://core.telegram.org/bots/api#deletemessage) has a 48-hour limit on removing messages. Telegram copies can outlive their TeleStore records.

Run `ng test --watch=false` for dashboard tests. For isolated database tests, set `TELESTORE_TEST_MONGOD` to a local `mongod` executable and run `mvn -Dtest=TrashIntegrationTest test` from the Java project. The tests create a temporary single-node replica set on loopback and mock Telegram.

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 22.1.5.

## Development server

To start a local development server, run:

```bash
ng serve
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Running unit tests

To execute unit tests with the [Vitest](https://vitest.dev/) test runner, use the following command:

```bash
ng test
```

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.

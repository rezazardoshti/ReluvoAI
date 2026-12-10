import type { Request } from 'express';

export type ManagementAccess = string | undefined | { platformCookie: string | undefined };

export function isPlatformManagement(request: Request) {
  return request.path.toLowerCase().startsWith('/v1/platform/');
}

export function managementAccess(request: Request): ManagementAccess {
  return isPlatformManagement(request)
    ? { platformCookie: request.headers.cookie }
    : request.headers.cookie;
}

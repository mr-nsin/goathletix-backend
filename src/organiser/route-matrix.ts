import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import { RequestMethod } from '@nestjs/common';
import type { Type } from '@nestjs/common';
import { PERMISSION_KEY, type Permission } from './permissions';

/**
 * Route enumeration shared by the tenant-isolation matrix test. It discovers every *.controller.ts
 * under src/ by itself, so a controller nobody remembered to list is still checked.
 */

export interface MatrixRoute {
  controller: string;
  handler: string;
  /** Controller path + method path, no leading slash. */
  fullPath: string;
  verb: string;
  guards: string[];
  permission: Permission | undefined;
  /** Names of every :param in fullPath. */
  pathParams: string[];
  /** Param name -> true when a ParseUUIDPipe is attached to the @Param(name). */
  uuidPiped: Record<string, boolean>;
  /** Stable key `Controller.handler`, used in the ownership registry. */
  id: string;
}

const SRC = path.resolve(__dirname, '..');

function controllerFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) controllerFiles(full, out);
    else if (/\.controller\.ts$/.test(entry.name)) out.push(full);
  }
  return out;
}

export function discoverControllers(): Array<Type<unknown>> {
  const found: Array<Type<unknown>> = [];
  for (const file of controllerFiles(SRC)) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require(file) as Record<string, unknown>;
    for (const exported of Object.values(mod)) {
      if (
        typeof exported === 'function' &&
        Reflect.getMetadata('path', exported) !== undefined &&
        !found.includes(exported as Type<unknown>)
      )
        found.push(exported as Type<unknown>);
    }
  }
  return found;
}

function join(...parts: string[]): string {
  return parts
    .map((p) => p.replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
    .join('/');
}

const PARAM_TYPE = 5; // RouteParamtypes.PARAM

export function enumerateRoutes(
  controllers: Array<Type<unknown>> = discoverControllers(),
): MatrixRoute[] {
  const out: MatrixRoute[] = [];
  for (const ctrl of controllers) {
    const base = String(Reflect.getMetadata('path', ctrl));
    const classGuards = (Reflect.getMetadata('__guards__', ctrl) ??
      []) as Array<{ name: string }>;
    const proto = ctrl.prototype as Record<string, unknown>;
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (name === 'constructor') continue;
      const fn = proto[name];
      if (typeof fn !== 'function') continue;
      const method = Reflect.getMetadata('method', fn) as number | undefined;
      if (method === undefined) continue;
      const fullPath = join(base, String(Reflect.getMetadata('path', fn)));
      const methodGuards = (Reflect.getMetadata('__guards__', fn) ??
        []) as Array<{ name: string }>;
      const args = (Reflect.getMetadata('__routeArguments__', ctrl, name) ??
        {}) as Record<string, { data?: string; pipes?: unknown[] }>;
      const uuidPiped: Record<string, boolean> = {};
      for (const [key, arg] of Object.entries(args)) {
        if (!key.startsWith(`${PARAM_TYPE}:`) || !arg.data) continue;
        uuidPiped[arg.data] = (arg.pipes ?? []).some((p) => {
          const n =
            typeof p === 'function'
              ? p.name
              : (p as { constructor: { name: string } }).constructor.name;
          return n === 'ParseUUIDPipe';
        });
      }
      out.push({
        controller: ctrl.name,
        handler: name,
        id: `${ctrl.name}.${name}`,
        fullPath,
        verb: RequestMethod[method],
        guards: [...classGuards, ...methodGuards].map((g) => g.name),
        permission: Reflect.getMetadata(PERMISSION_KEY, fn) as
          Permission | undefined,
        pathParams: [...fullPath.matchAll(/:(\w+)/g)].map((m) => m[1]),
        uuidPiped,
      });
    }
  }
  return out;
}

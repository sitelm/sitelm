import React from 'react';

export interface ExtensionNavItem {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
}

export interface ExtensionRoute {
  path: string;
  element: React.ReactElement;
  protected?: boolean;
}

const navItems: ExtensionNavItem[] = [];
const routes: ExtensionRoute[] = [];

export function registerNavItem(item: ExtensionNavItem) {
  if (!navItems.some((existing) => existing.to === item.to)) {
    navItems.push(item);
  }
}

export function registerRoute(route: ExtensionRoute) {
  if (!routes.some((existing) => existing.path === route.path)) {
    routes.push(route);
  }
}

export function getExtensionNavItems(): ExtensionNavItem[] {
  return navItems;
}

export function getExtensionRoutes(): ExtensionRoute[] {
  return routes;
}

import React, { createContext, useContext, useEffect, useState } from 'react';
import { api } from './api';

export interface PlanSummary {
  tier_id?: string;
  name: string;
  status: string;
  messages_used?: number;
  messages_cap?: number;
  bots_cap?: number;
  pages_used?: number;
  pages_cap?: number;
  white_label?: boolean;
  trial_days_left?: number;
  upgrade_url?: string;
}

export interface Capabilities {
  edition: 'oss' | 'cloud';
  billing: boolean;
  public_signup: boolean;
  oauth: string[];
  managed_llm: boolean;
  custom_domains: boolean;
  platform_admin?: boolean;
  stripe_configured?: boolean;
  plan?: PlanSummary;
}

const DEFAULT_OSS: Capabilities = {
  edition: 'oss',
  billing: false,
  public_signup: false,
  oauth: [],
  managed_llm: false,
  custom_domains: false,
};

const CapabilitiesContext = createContext<Capabilities>(DEFAULT_OSS);

export function CapabilitiesProvider({ children }: { children: React.ReactNode }) {
  const [caps, setCaps] = useState<Capabilities>(DEFAULT_OSS);

  useEffect(() => {
    api<Capabilities>('/api/capabilities')
      .then((d) => {
        if (d && d.edition) setCaps({ ...DEFAULT_OSS, ...d, oauth: d.oauth || [] });
      })
      .catch(() => {});
  }, []);

  return <CapabilitiesContext.Provider value={caps}>{children}</CapabilitiesContext.Provider>;
}

export function useCapabilities(): Capabilities {
  return useContext(CapabilitiesContext);
}

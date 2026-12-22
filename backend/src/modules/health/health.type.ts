export interface DependencyHealth {
    status: 'up' | 'down';
    latencyMs?: number;
    error?: string;
}

export interface ReadinessResult {
  isReady: boolean;
  checks: {
    postgres: DependencyHealth;
    redis: DependencyHealth;
  };
}


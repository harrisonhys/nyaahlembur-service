import initialSchema from "./migrations/001_initial.sql" with { type: "text" };

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const migrations: Migration[] = [{ version: 1, name: "initial", sql: initialSchema }];

export function flatten(
  value: unknown,
  prefix?: string,
  problems?: string[],
): { flat: Map<string, string>; problems: string[] };

const source = String(process.env.ERPMRO_PM_SOURCE || 'json')
    .trim()
    .toLowerCase();
if (!['json', 'postgres'].includes(source))
    throw new Error('ERPMRO_PM_SOURCE must be either "json" or "postgres".');

export const erpmroPmSource = source;
export const usesPostgresPm = source === 'postgres';

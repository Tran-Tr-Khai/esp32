import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const workflowDataDirectory = path.resolve(
    process.env.ERPMRO_WORKFLOW_DATA_DIR || path.join(projectRoot, 'docs', 'mro')
);
const defaultWorkflowFixturePath = process.env.ERPMRO_WORKFLOW_DATA_DIR
    ? path.join(workflowDataDirectory, 'mockup-data.json')
    : path.join(projectRoot, 'fixtures', 'erpmro', 'mockup-data.json');

export const workflowFixturePath = path.resolve(
    process.env.ERPMRO_WORKFLOW_FIXTURE_FILE || defaultWorkflowFixturePath
);
export const legacyPartsCatalogPath = path.resolve(
    process.env.ERPMRO_PARTS_CATALOG_FILE ||
        path.join(workflowDataDirectory, 'imported-parts-catalog.json')
);

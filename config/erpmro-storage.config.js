import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import dotenv from 'dotenv';

dotenv.config();

const projectRoot = fileURLToPath(new URL('../', import.meta.url));

export const erpmroDataDirectory = path.resolve(
    process.env.ERPMRO_DATA_DIR || path.join(projectRoot, '..', 'erpmro-data')
);

const directoryUrl = (directory) => pathToFileURL(`${directory}${path.sep}`);

export const documentStorageDirectory = path.join(erpmroDataDirectory, 'documents');
export const workflowStorageDirectory = path.join(erpmroDataDirectory, 'workflow');
export const machineImageDirectory = path.join(erpmroDataDirectory, 'images', 'machines');
export const partImageDirectory = path.join(erpmroDataDirectory, 'images', 'parts');
export const repairImageDirectory = path.join(erpmroDataDirectory, 'images', 'repairs');
export const workOrderImageDirectory = path.join(erpmroDataDirectory, 'images', 'work-orders');

export const machineImageDirectoryUrl = directoryUrl(machineImageDirectory);
export const partImageDirectoryUrl = directoryUrl(partImageDirectory);
export const repairImageDirectoryUrl = directoryUrl(repairImageDirectory);
export const workOrderImageDirectoryUrl = directoryUrl(workOrderImageDirectory);
export const workflowStorageDirectoryUrl = directoryUrl(workflowStorageDirectory);

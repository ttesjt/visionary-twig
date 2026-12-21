import path from 'node:path';
import { addPackage, packageOptions, PACKAGE_HELP } from './packages/add.mjs';

try {
  const options = packageOptions(process.argv.slice(2));
  if (options.help) console.log(PACKAGE_HELP);
  else {
    const result = await addPackage(path.resolve(import.meta.dirname, '..'), options);
    console.log(
      'Created ' +
        result.name +
        ' in ' +
        result.destination +
        '. Review and commit the package and lockfile.'
    );
  }
} catch (error) {
  console.error(error.stack ?? error.message);
  process.exitCode = 1;
}

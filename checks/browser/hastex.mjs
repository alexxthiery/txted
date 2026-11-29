// Whether the TeX programs the LaTeX preview needs are installed, looking where the server looks.

import fs from 'node:fs';
import path from 'node:path';

const FOLDERS = [...(process.env.PATH ?? '').split(':'), '/Library/TeX/texbin', '/usr/local/bin', '/opt/homebrew/bin', '/usr/bin'];
export const hasTex = ['latexmk', 'synctex'].every((tool) => FOLDERS.some((folder) => fs.existsSync(path.join(folder, tool))));

export const gitignore = `node_modules/
dist/
build/
.data/
.env
.env.*
!.env.example
*.log
.DS_Store
.vscode/
`;

export function artifact(files: Record<string, string>) {
  const actions = Object.entries(files).map(([path, content]) =>
    `<boltAction type="file" filePath="${path}">${content}</boltAction>`
  );
  return `<boltArtifact id="project-import" title="Project Files">\n${actions.join('\n')}\n</boltArtifact>`;
}

declare module "@iconify-json/vscode-icons/icons.json" {
  interface IconifyIconData {
    body: string;
    width?: number;
    height?: number;
  }
  const data: {
    width?: number;
    height?: number;
    icons: Record<string, IconifyIconData>;
  };
  export default data;
}

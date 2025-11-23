import * as vscode from 'vscode';
import JSZip from 'jszip';

export class ZipDocument implements vscode.CustomDocument {
    constructor(
        public readonly uri: vscode.Uri,
        public readonly zipData: JSZip
    ) {}

    dispose(): void {
        // Cleanup if needed
    }
}

export class ZipViewerProvider implements vscode.CustomReadonlyEditorProvider<ZipDocument> {
    public static readonly viewType = 'zipViewer.zipFile';

    constructor(private readonly extensionUri: vscode.Uri) {}

    async openCustomDocument(
        uri: vscode.Uri,
        openContext: vscode.CustomDocumentOpenContext,
        token: vscode.CancellationToken
    ): Promise<ZipDocument> {
        const fileData = await vscode.workspace.fs.readFile(uri);
        const zip = await JSZip.loadAsync(fileData);
        return new ZipDocument(uri, zip);
    }

    async resolveCustomEditor(
        document: ZipDocument,
        webviewPanel: vscode.WebviewPanel,
        token: vscode.CancellationToken
    ): Promise<void> {
        webviewPanel.webview.options = {
            enableScripts: true
        };

        webviewPanel.webview.html = await this.getHtmlForWebview(webviewPanel.webview, document);

        // Handle messages from webview
        webviewPanel.webview.onDidReceiveMessage(async (message) => {
            switch (message.command) {
                case 'openFile':
                    await this.openFileFromZip(document, message.path);
                    break;
            }
        });
    }

    private async openFileFromZip(document: ZipDocument, filePath: string): Promise<void> {
        const file = document.zipData.file(filePath);
        if (!file) {
            vscode.window.showErrorMessage(`File not found: ${filePath}`);
            return;
        }

        try {
            // Try to read as text first
            const content = await file.async('string');
            const doc = await vscode.workspace.openTextDocument({
                content: content,
                language: this.getLanguageId(filePath)
            });
            await vscode.window.showTextDocument(doc, { preview: true });
        } catch (error) {
            // If text fails, it's likely binary
            vscode.window.showInformationMessage('Binary file - cannot display content directly');
        }
    }

    private getLanguageId(filePath: string): string {
        const ext = filePath.split('.').pop()?.toLowerCase();
        const languageMap: { [key: string]: string } = {
            'js': 'javascript',
            'ts': 'typescript',
            'json': 'json',
            'html': 'html',
            'css': 'css',
            'md': 'markdown',
            'py': 'python',
            'java': 'java',
            'xml': 'xml',
            'yml': 'yaml',
            'yaml': 'yaml',
            'txt': 'plaintext'
        };
        return languageMap[ext || ''] || 'plaintext';
    }

    private async getHtmlForWebview(webview: vscode.Webview, document: ZipDocument): Promise<string> {
        const files: Array<{ path: string; size: number; isDirectory: boolean }> = [];
        
        document.zipData.forEach((relativePath, file) => {
            files.push({
                path: relativePath,
                size: file.dir ? 0 : 0,
                isDirectory: file.dir
            });
        });

        // Sort: directories first, then alphabetically
        files.sort((a, b) => {
            if (a.isDirectory && !b.isDirectory) { return -1; }
            if (!a.isDirectory && b.isDirectory) { return 1; }
            return a.path.localeCompare(b.path);
        });

        const fileListHtml = files.map(file => {
            const icon = file.isDirectory ? '📁' : '📄';
            const sizeStr = file.isDirectory ? '' : this.formatBytes(file.size);
            const clickable = file.isDirectory ? '' : `onclick="openFile('${file.path}')" style="cursor: pointer;"`;
            const hoverClass = file.isDirectory ? '' : 'file-row';
            
            return `
                <tr class="${hoverClass}" ${clickable}>
                    <td style="padding: 8px; font-family: 'Consolas', 'Courier New', monospace;">${icon} ${file.path}</td>
                    <td style="padding: 8px; text-align: right; font-family: 'Consolas', 'Courier New', monospace;">${sizeStr}</td>
                </tr>
            `;
        }).join('');

        return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Zip Viewer</title>
    <style>
        body {
            font-family: var(--vscode-font-family);
            color: var(--vscode-foreground);
            background-color: var(--vscode-editor-background);
            padding: 20px;
        }
        h2 {
            color: var(--vscode-foreground);
            border-bottom: 1px solid var(--vscode-panel-border);
            padding-bottom: 10px;
        }
        table {
            width: 100%;
            border-collapse: collapse;
            margin-top: 20px;
        }
        th {
            text-align: left;
            padding: 8px;
            background-color: var(--vscode-editor-inactiveSelectionBackground);
            border-bottom: 1px solid var(--vscode-panel-border);
            font-family: 'Consolas', 'Courier New', monospace;
        }
        tr:hover:not(:first-child) {
            background-color: var(--vscode-list-hoverBackground);
        }
        .file-row {
            cursor: pointer;
        }
        .file-row:hover td {
            color: var(--vscode-textLink-activeForeground);
        }
        .info {
            color: var(--vscode-descriptionForeground);
            margin-bottom: 20px;
        }
    </style>
</head>
<body>
    <h2>📦 ${document.uri.fsPath.split('\\').pop()}</h2>
    <div class="info">Total files: ${files.length} | Click on a file to view its contents</div>
    
    <table>
        <thead>
            <tr>
                <th>File Path</th>
                <th style="text-align: right;">Size</th>
            </tr>
        </thead>
        <tbody>
            ${fileListHtml}
        </tbody>
    </table>

    <script>
        const vscode = acquireVsCodeApi();
        
        function openFile(path) {
            vscode.postMessage({
                command: 'openFile',
                path: path
            });
        }
    </script>
</body>
</html>`;
    }

    private formatBytes(bytes: number): string {
        if (bytes === 0) {
            return '0 Bytes';
        }
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i];
    }
}

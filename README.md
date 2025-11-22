# How to Run the PDF Annotator

## The Issue

The PDF reader requires a web server to function properly. When opening `index.html` directly from the file system (`file://` protocol), PDF.js cannot load its worker due to browser security restrictions, resulting in white/blank pages.

## Solution: Run a Local Web Server

I've started a local HTTP server for you. The server is currently running on port 8000.

### ✅ Current Status
**Server is RUNNING** at: `http://localhost:8000`

### 🚀 How to Use

1. **Open your browser** and navigate to:
   ```
   http://localhost:8000/index.html
   ```

2. **Upload a PDF** by clicking the upload area or dragging and dropping a PDF file

3. **Start annotating** with the tools on the left sidebar!

### 🔄 Restarting the Server (If Needed)

If you close the terminal or need to restart the server later:

1. Open PowerShell or Command Prompt
2. Navigate to the project directory:
   ```powershell
   cd c:\Users\JaganC\static
   ```
3. Start the server:
   ```powershell
   npx -y http-server -p 8000 -c-1
   ```
4. Open your browser to: `http://localhost:8000/index.html`

### 🛑 Stopping the Server

To stop the server, press `Ctrl+C` in the terminal where it's running.

### ⚠️ Important Notes

- **Always use `http://localhost:8000/index.html`** - Do NOT use `file:///` URLs
- The server must be running for the PDF reader to work
- Keep the terminal window open while using the application
- The server is only accessible from your computer (localhost)

### 💡 Alternative Servers

If you prefer a different server, you can use:

**Python (if installed):**
```powershell
python -m http.server 8000
# or
py -m http.server 8000
```

**Node.js live-server:**
```powershell
npx -y live-server --port=8000
```

---

**Your PDF Annotator is ready to use at http://localhost:8000/index.html! 🎉**

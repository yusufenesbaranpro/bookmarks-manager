document.addEventListener('DOMContentLoaded', () => {
  const urlInput = document.getElementById('url-input');
  const processBtn = document.getElementById('process-btn');
  const urlCountEl = document.getElementById('url-count');
  const duplicateCountEl = document.getElementById('duplicate-count');
  const resultsTbody = document.getElementById('results-tbody');
  const emptyState = document.getElementById('empty-state');
  const statsEl = document.getElementById('stats');
  
  const overlay = document.getElementById('processing-overlay');
  const progressBar = document.getElementById('progress-bar');
  
  const exportHtmlBtn = document.getElementById('export-html');
  const exportMdBtn = document.getElementById('export-md');
  const exportJsonBtn = document.getElementById('export-json');
  const exportCsvBtn = document.getElementById('export-csv');

  const importBtn = document.getElementById('import-btn');
  const importInput = document.getElementById('import-html-input');

  let processedData = [];
  const folders = ['Unsorted', 'Work', 'Personal', 'Reading List'];

  // Default invalid favicon SVG
  const fallbackFavicon = `data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjM2YzZjQ2IiBzdHJva2Utd2lkdGg9IjIiPjxwYXRoIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIgZD0iTTEzLjgyOCAzbS0zLjgyOCAwQTEwIDEwIDAgMCAwIDIgMTNtMTAgMTAgMTAgLTEwIiAvPjwvc3ZnPg==`;

  // Monitor input for duplicates real-time
  urlInput.addEventListener('input', () => {
    const rawLines = urlInput.value.split('\n').map(l => l.trim()).filter(l => l);
    const validUrls = rawLines.map(formatUrl).filter(l => isValidUrl(l));
    const uniqueUrls = [...new Set(validUrls)];
    
    urlCountEl.textContent = `${uniqueUrls.length} URL(s) detected`;
    
    const duplicates = validUrls.length - uniqueUrls.length;
    if (duplicates > 0) {
      duplicateCountEl.textContent = `${duplicates} duplicate(s) removed`;
      duplicateCountEl.classList.remove('hidden');
    } else {
      duplicateCountEl.classList.add('hidden');
    }
  });

  processBtn.addEventListener('click', async () => {
    const rawLines = urlInput.value.split('\n').map(l => l.trim()).filter(l => l);
    const validUrls = [...new Set(rawLines.map(formatUrl).filter(l => isValidUrl(l)))];
    
    if (validUrls.length === 0) return alert('Lütfen geçerli bir URL girin (örnek: google.com veya https://example.com).');

    // Show processing state
    overlay.classList.remove('hidden');
    progressBar.style.width = '20%';
    
    try {
      const chunkSize = 15;
      const chunks = [];
      for (let i = 0; i < validUrls.length; i += chunkSize) {
          chunks.push(validUrls.slice(i, i + chunkSize));
      }
      
      let processedCount = 0;
      
      for (const chunk of chunks) {
          // Incrementally fetch to avoid Vercel's 10sec Lambda timeout limit
          const response = await fetch('/api/fetch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ urls: chunk })
          });
          
          if (!response.ok) throw new Error('Failed to fetch data chunk: ' + response.statusText);

          const data = await response.json();
          processedCount += chunk.length;
          progressBar.style.width = `${20 + (55 * (processedCount / validUrls.length))}%`;
          
          // Perform intelligent merge
          data.forEach(newItem => {
            const existingIndex = processedData.findIndex(item => item.url === newItem.url);
            if (existingIndex !== -1) {
              processedData[existingIndex] = {
                ...processedData[existingIndex],
                title: newItem.title,
                favicon: newItem.favicon,
                status: newItem.status,
                isLive: newItem.isLive
              };
            } else {
              processedData.unshift({ ...newItem, folder: 'Unsorted' });
            }
          });
          
          // Render table incrementally so user doesn't wait
          renderTable();
          updateExportButtons();
      }
      
      progressBar.style.width = '100%';
      
      // Clear input since they are now absorbed into the data center
      urlInput.value = '';
      urlCountEl.textContent = '0 URLs detected';
      duplicateCountEl.classList.add('hidden');
      
    } catch (err) {
      alert('Error fetching metadata: ' + err.message);
    } finally {
      setTimeout(() => {
        overlay.classList.add('hidden');
        progressBar.style.width = '0%';
      }, 400);
    }
  });

  function formatUrl(string) {
    if (!string.startsWith('http://') && !string.startsWith('https://')) {
      return 'https://' + string;
    }
    return string;
  }

  function isValidUrl(string) {
    try {
      new URL(string);
      return true;
    } catch (_) {
      return false;  
    }
  }

  function renderTable() {
    resultsTbody.innerHTML = '';
    
    if (processedData.length === 0) {
      resultsTbody.appendChild(emptyState);
      statsEl.textContent = 'Waiting for input...';
      return;
    }

    const liveCount = processedData.filter(d => d.isLive).length;
    statsEl.textContent = `${liveCount}/${processedData.length} Live`;

    processedData.forEach((item, index) => {
      const tr = document.createElement('tr');
      tr.className = 'hover:bg-white/[0.03] transition-colors duration-200 group';
      
      const badgeColor = item.isLive ? 'bg-brand-500/10 text-brand-400 border-brand-500/20' : 'bg-rose-500/10 text-rose-400 border-rose-500/20';
      const statusText = item.status === 'Timeout' ? 'Timeout' : (item.isLive ? (item.status === 200 ? '200 OK' : `Live (${item.status})`) : `${item.status || 'Error'}`);

      tr.innerHTML = `
        <td class="px-6 py-4 text-center">
          <img src="${item.favicon || fallbackFavicon}" alt="favicon" class="w-6 h-6 mx-auto rounded-md bg-white p-0.5 object-cover shadow-sm" onerror="this.onerror=null; this.src='${fallbackFavicon}'">
        </td>
        <td class="px-4 py-4 max-w-sm truncate">
          <a href="${item.url}" target="_blank" rel="noopener noreferrer" class="font-medium text-gray-200 hover:text-brand-400 transition-colors truncate block text-[13px]" title="${item.title}">${item.title}</a>
          <div class="text-[11px] text-gray-500 truncate mt-1" title="${item.url}">${item.url}</div>
        </td>
        <td class="px-4 py-4">
          <span class="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-semibold border ${badgeColor} tracking-wide backdrop-blur-sm shadow-sm">${statusText}</span>
        </td>
        <td class="px-4 py-4">
          <select class="folder-select bg-dark-900/50 border border-white/10 text-gray-300 hover:text-white text-xs rounded-lg shadow-inner focus:ring-2 focus:ring-brand-500 focus:border-brand-500 block w-full p-2.5 transition-colors cursor-pointer" data-index="${index}">
            ${folders.map(f => `<option value="${f}" ${item.folder === f ? 'selected' : ''}>${f}</option>`).join('')}
            <option disabled>──────────</option>
            <option value="__NEW__" class="text-brand-400 font-semibold">+ Create New Folder</option>
          </select>
        </td>
        <td class="px-4 py-4 text-center">
          <button class="delete-btn inline-flex text-gray-500 hover:text-rose-400 opacity-0 group-hover:opacity-100 transition-all duration-300 p-2 hover:bg-rose-400/10 rounded-lg hover:shadow-sm" data-index="${index}" title="Remove Bookmark">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
          </button>
        </td>
      `;
      resultsTbody.appendChild(tr);
    });

    // Delegated events or direct binding
    document.querySelectorAll('.folder-select').forEach(el => {
      el.addEventListener('change', (e) => {
        const idx = e.target.getAttribute('data-index');
        const selectedValue = e.target.value;

        if (selectedValue === '__NEW__') {
          const newFolder = prompt("Yeni klasör adını girin:");
          if (newFolder && newFolder.trim() !== "") {
            const folderName = newFolder.trim();
            if (!folders.includes(folderName)) {
              folders.push(folderName);
            }
            processedData[idx].folder = folderName;
            renderTable();
          } else {
            // Cancelled or empty string -> revert selection
            e.target.value = processedData[idx].folder;
          }
        } else {
          processedData[idx].folder = selectedValue;
        }
      });
    });

    document.querySelectorAll('.delete-btn').forEach(el => {
      el.addEventListener('click', (e) => {
        const idx = e.currentTarget.getAttribute('data-index');
        processedData.splice(idx, 1);
        renderTable();
        updateExportButtons();
      });
    });
  }

  function updateExportButtons() {
    if (processedData.length > 0) {
      exportHtmlBtn.classList.remove('hidden');
      exportMdBtn.classList.remove('hidden');
      exportJsonBtn.classList.remove('hidden');
      exportCsvBtn.classList.remove('hidden');
    } else {
      exportHtmlBtn.classList.add('hidden');
      exportMdBtn.classList.add('hidden');
      exportJsonBtn.classList.add('hidden');
      exportCsvBtn.classList.add('hidden');
    }
  }

  // --- Export Logic ---
  const downloadFile = (filename, content, type) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  exportJsonBtn.addEventListener('click', () => {
    downloadFile('bookmarks.json', JSON.stringify(processedData, null, 2), 'application/json');
  });

  exportCsvBtn.addEventListener('click', () => {
    let csv = 'Title,URL,Folder,Status\n';
    processedData.forEach(item => {
      const escape = (str) => '"' + (str || '').replace(/"/g, '""') + '"';
      csv += `${escape(item.title)},${escape(item.url)},${escape(item.folder)},${escape(item.status || 'Live')}\n`;
    });
    downloadFile('bookmarks.csv', csv, 'text/csv');
  });

  importBtn.addEventListener('click', () => {
    importInput.click();
  });

  importInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const htmlContent = event.target.result;
      const parser = new DOMParser();
      const doc = parser.parseFromString(htmlContent, 'text/html');
      
      const aTags = doc.querySelectorAll('a');
      let newBookmarksCount = 0;
      
      aTags.forEach(a => {
        const url = a.href;
        
        // Skip duplicate URLs
        if (processedData.some(item => item.url === url)) return;
        if (!isValidUrl(url) || url.startsWith('javascript:') || url.startsWith('chrome:')) return;

        let folderName = 'Unsorted';
        const dlParent = a.closest('dl');
        if (dlParent && dlParent.previousElementSibling) {
            const el = dlParent.previousElementSibling;
            if (el.tagName.toLowerCase() === 'h3') {
                folderName = el.textContent;
            } else {
                const h3 = el.querySelector('h3');
                if (h3) folderName = h3.textContent;
            }
        }
        
        // Add new folder if it doesn't exist
        if (!folders.includes(folderName)) {
            folders.push(folderName);
        }

        processedData.push({
          url: url,
          title: a.textContent || url,
          favicon: a.getAttribute('icon') || '',
          folder: folderName,
          isLive: true, // Assuming imported bookmarks are live unless checked
          status: 'Imported'
        });
        
        newBookmarksCount++;
      });
      
      if (newBookmarksCount > 0) {
        renderTable();
        updateExportButtons();
        alert(`Başarıyla ${newBookmarksCount} yeni yer imi içe aktarıldı ve birleştirildi!`);
      } else {
        alert('Yeni bir yer imi bulunamadı veya içe aktarılanların hepsi listede zaten mevcut.');
      }
      
      importInput.value = '';
    };
    reader.readAsText(file);
  });

  exportMdBtn.addEventListener('click', () => {
    let md = '# Bookmarks\n\nGenerated by Pro Bookmark Manager\n\n';
    const grouped = processedData.reduce((acc, item) => {
      if (!acc[item.folder]) acc[item.folder] = [];
      acc[item.folder].push(item);
      return acc;
    }, {});

    for (const folder of Object.keys(grouped).sort()) {
      md += `## ${folder}\n`;
      grouped[folder].forEach(item => {
        md += `- [${item.title.replace(/\[/g, '\\[').replace(/\]/g, '\\]')}](${item.url})\n`;
      });
      md += '\n';
    }
    
    downloadFile('links.md', md, 'text/markdown');
  });

  exportHtmlBtn.addEventListener('click', () => {
    const epoch = Math.floor(Date.now() / 1000);
    // Standard NETSCAPE Bookmark Format
    let html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<!-- This is an automatically generated file.
     It will be read and overwritten.
     DO NOT EDIT! -->
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks Menu</H1>
<DL><p>\n`;

    const grouped = processedData.reduce((acc, item) => {
      if (!acc[item.folder]) acc[item.folder] = [];
      acc[item.folder].push(item);
      return acc;
    }, {});

    for (const folder of Object.keys(grouped).sort()) {
      html += `    <DT><H3 ADD_DATE="${epoch}" LAST_MODIFIED="${epoch}">${folder}</H3>\n`;
      html += `    <DL><p>\n`;
      grouped[folder].forEach(item => {
        const iconAttr = item.favicon ? ` ICON="${item.favicon}"` : '';
        html += `        <DT><A HREF="${item.url}" ADD_DATE="${epoch}"${iconAttr}>${item.title}</A>\n`;
      });
      html += `    </DL><p>\n`;
    }

    html += `</DL><p>`;

    downloadFile('bookmarks.html', html, 'text/html');
  });
});

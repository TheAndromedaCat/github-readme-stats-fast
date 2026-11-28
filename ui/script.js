const tabs = document.querySelectorAll('.tab');
const preview = document.getElementById('preview');
const markdown = document.getElementById('markdown');
const githubGroup = document.getElementById('github-group');
const wakatimeGroup = document.getElementById('wakatime-group');
const repoUsernameGroup = document.getElementById('repo-username-group');
const repoGroup = document.getElementById('repo-group');
const gistGroup = document.getElementById('gist-group');
const awayFields = document.querySelectorAll('.away-field');
const githubUsernameInput = document.getElementById('github-username');
const wakatimeUsernameInput = document.getElementById('wakatime-username');
const repoUsernameInput = document.getElementById('repo-username');
const repoInput = document.getElementById('repo');
const gistInput = document.getElementById('gist-id');
const loadingOverlay = document.getElementById('loading-overlay');
const successToast = document.getElementById('success-toast');

let currentType = 'core';
let debounceTimer;

// Tab switching
tabs.forEach(tab => {
  tab.addEventListener('click', () => {
    tabs.forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    currentType = tab.dataset.type;
    
    // Hide all groups first
    githubGroup.style.display = 'none';
    wakatimeGroup.style.display = 'none';
    repoUsernameGroup.style.display = 'none';
    repoGroup.style.display = 'none';
    gistGroup.style.display = 'none';
    awayFields.forEach(el => {
      el.style.display = 'none';
    });
    
    // Show relevant groups based on current type
    switch(currentType) {
      case 'core':
      case 'streak':
        githubGroup.style.display = 'flex';
        break;
      case 'away':
        githubGroup.style.display = 'flex';
        awayFields.forEach(el => {
          el.style.display = 'flex';
        });
        break;
      case 'wakatime':
        wakatimeGroup.style.display = 'flex';
        break;
      case 'repo':
        repoUsernameGroup.style.display = 'flex';
        repoGroup.style.display = 'flex';
        break;
      case 'gist':
        gistGroup.style.display = 'flex';
        break;
    }
    
    updatePreview();
  });
});

// Input event listeners with debouncing
document.querySelectorAll('.options input, .options select').forEach(el => {
  const eventName = el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input';
  el.addEventListener(eventName, () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(updatePreview, eventName === 'change' ? 100 : 500);
  });
});

function buildAwayQueryParams(username) {
  const params = new URLSearchParams();
  if (username) {
    params.set('username', username);
  }

  const statusVal = document.getElementById('away-status').value;
  const layoutVal = document.getElementById('away-layout').value;
  const messageVal = document.getElementById('away-message').value.trim();
  const returnDateVal = document.getElementById('away-return-date').value;
  const returnFormatVal = document.getElementById('away-return-format').value;
  const timezoneVal = document.getElementById('away-timezone').value.trim();
  const workingHoursVal = document.getElementById('away-working-hours').value.trim();
  const activeDaysVal = document.getElementById('away-active-days').value.trim();
  const statusColorVal = document.getElementById('away-status-color').value.trim().replace(/^#/, '');

  const autoSchedule = document.getElementById('away-auto-schedule').checked;
  const showMessage = document.getElementById('away-show-message').checked;
  const showLastActive = document.getElementById('away-show-last-active').checked;
  const showBadge = document.getElementById('away-show-badge').checked;
  const showEmoji = document.getElementById('away-show-emoji').checked;
  const showIcons = document.getElementById('away-show-icons').checked;
  const hideTitle = document.getElementById('away-hide-title').checked;
  const hideBorder = document.getElementById('away-hide-border').checked;

  if (statusVal) params.set('status', statusVal);
  if (layoutVal && layoutVal !== 'default') params.set('layout', layoutVal);
  if (messageVal) params.set('message', messageVal);
  if (returnDateVal) {
    params.set('return_date', returnDateVal);
    if (returnFormatVal && returnFormatVal !== 'both') {
      params.set('return_format', returnFormatVal);
    }
  }
  if (timezoneVal) params.set('timezone', timezoneVal);
  if (workingHoursVal) params.set('working_hours', workingHoursVal);
  if (activeDaysVal) params.set('active_days', activeDaysVal);
  if (statusColorVal) params.set('status_color', statusColorVal);
  if (autoSchedule) params.set('auto_schedule', 'true');

  const hideList = [];
  if (!showMessage) hideList.push('message');
  if (!showLastActive) hideList.push('last_active');
  if (hideList.length > 0) params.set('hide', hideList.join(','));

  if (!showBadge) params.set('hide_badge', 'true');
  if (!showEmoji) params.set('show_emoji', 'false');
  if (!showIcons) params.set('show_icons', 'false');
  if (hideTitle) params.set('hide_title', 'true');
  if (hideBorder) params.set('hide_border', 'true');

  return params.toString();
}

function getCardUrl(type) {
  const theme = document.getElementById('theme').value;
  let username, repo, gistId;
  
  // Get the appropriate username based on card type
  switch(currentType) {
    case 'core':
    case 'streak':
    case 'away':
      username = githubUsernameInput.value.trim() || "pranesh-2005";
      break;
    case 'wakatime':
      username = wakatimeUsernameInput.value.trim() || "praneshjs";
      break;
    case 'repo':
      username = repoUsernameInput.value.trim() || "pranesh-2005";
      repo = repoInput.value.trim() || "github-readme-stats-fast";
      break;
    case 'gist':
      gistId = gistInput.value.trim() || "bbfce31e0217a3689c8d961a356cb10d";
      break;
  }

  let base = "https://github-readme-stats-fast.vercel.app/api";

  switch(type) {
    case "stats":
      base += `?username=${encodeURIComponent(username)}&show_icons=true`;
      break;
    case "streak":
      base += `/streak?username=${encodeURIComponent(username)}`;
      break;
    case "away":
      base += `/away?${buildAwayQueryParams(username)}`;
      break;
    case "top-langs":
      base += `/top-langs/?username=${encodeURIComponent(username)}&layout=compact`;
      break;
    case "wakatime":
      base += `/wakatime?username=${encodeURIComponent(username)}`;
      break;
    case "repo":
      base += `/pin/?username=${encodeURIComponent(username)}&repo=${encodeURIComponent(repo)}`;
      break;
    case "gist":
      base += `/gist?id=${encodeURIComponent(gistId)}`;
      break;
  }

  if (theme) {
    base += `&theme=${encodeURIComponent(theme)}`;
  }

  return base;
}

function showLoading() {
  loadingOverlay.classList.add('show');
}

function hideLoading() {
  loadingOverlay.classList.remove('show');
}

function showError(msg) {
  hideLoading();
  preview.innerHTML = `<div class="error-message">${msg}</div>`;
}

function showToast(message) {
  const toast = document.getElementById('success-toast');
  toast.querySelector('span:last-child').textContent = message;
  toast.classList.add('show');
  setTimeout(() => {
    toast.classList.remove('show');
  }, 3000);
}

function updatePreview() {
  showLoading();
  
  let urls = [];
  if (currentType === "core") {
    urls = [
      getCardUrl("stats"),
      getCardUrl("streak"),
      getCardUrl("top-langs")
    ];
  } else if (currentType === "streak") {
    urls = [getCardUrl("streak")];
  } else {
    urls = [getCardUrl(currentType)];
  }

  let md = "";
  let loaded = 0;
  let hasError = false;
  
  // Clear previous content
  const existingImages = preview.querySelectorAll('img, .error-message');
  existingImages.forEach(el => el.remove());

  urls.forEach((url, index) => {
    const img = document.createElement("img");
    img.src = url;
    img.alt = `GitHub Stats Card ${index + 1}`;
    img.style.opacity = '0';
    img.style.transform = 'translateY(20px)';
    
    img.onload = () => {
      loaded++;
      // Animate in
      setTimeout(() => {
        img.style.transition = 'all 0.5s ease';
        img.style.opacity = '1';
        img.style.transform = 'translateY(0)';
      }, index * 100);
      
      if (loaded === urls.length && !hasError) {
        hideLoading();
      }
    };
    
    img.onerror = () => {
      hasError = true;
      showError("Unable to load GitHub stats. Please check your username and try again.");
    };
    
    preview.appendChild(img);
    md += `![GitHub Stats](${url})\n`;
  });
  
  markdown.value = md.trim();
}

function refreshPreview() {
  updatePreview();
  showToast("Preview refreshed!");
}

async function copyCode() {
  try {
    await navigator.clipboard.writeText(markdown.value);
    showToast("Markdown copied to clipboard!");
  } catch (err) {
    // Fallback for older browsers
    markdown.select();
    document.execCommand("copy");
    showToast("Markdown copied to clipboard!");
  }
}

// Initialize
updatePreview();

// Add keyboard shortcuts
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey) {
    switch(e.key) {
      case 'c':
        if (e.target === markdown) {
          e.preventDefault();
          copyCode();
        }
        break;
      case 'r':
        e.preventDefault();
        refreshPreview();
        break;
    }
  }
});
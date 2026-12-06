/**
 * Service for querying public GitHub repositories for GPX files,
 * inspecting folder trees, and fetching raw GPX files with caching.
 */

export const DEFAULT_GITHUB_REPO_URL =
  'https://github.com/nietoperzow-netizen/app_assets/tree/main/HoryzontGPX';

export interface ParsedGithubTarget {
  owner: string;
  repo: string;
  branch: string;
  subpath: string;
  canonicalUrl: string;
}

export interface GithubGpxFileItem {
  id: string; // Unique key: owner/repo:path
  path: string; // full repo path, e.g. "HoryzontGPX/Warszawa_GPX/warszawa1.gpx"
  name: string; // clean file name e.g. "warszawa1.gpx"
  title: string; // display name e.g. "warszawa1"
  directory: string; // full folder path e.g. "HoryzontGPX/Warszawa_GPX"
  relativeDirectory: string; // path relative to subpath e.g. "Warszawa_GPX"
  folderName: string; // leaf folder name only, e.g. "Warszawa_GPX"
  sizeBytes: number;
  rawUrl: string;
}

export interface GithubRepoTreeResult {
  target: ParsedGithubTarget;
  files: GithubGpxFileItem[];
  folders: string[];
}

// In-memory session caches to preserve API rate limits (60 req/hr on GitHub REST API)
const treeCache = new Map<string, { timestamp: number; data: GithubRepoTreeResult }>();
const gpxContentCache = new Map<string, string>();
const DEFAULT_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

/**
 * Parses user-provided GitHub URL or owner/repo shorthand into structured target.
 * Examples supported:
 * - "username/repo"
 * - "https://github.com/username/repo"
 * - "https://github.com/username/repo/tree/main/subfolder/routes"
 * - "https://github.com/username/repo/tree/master"
 */
export function parseGithubRepoInput(input: string): ParsedGithubTarget | null {
  const clean = input.trim();
  if (!clean) return null;

  try {
    let cleanUrl = clean;
    if (cleanUrl.startsWith('git@github.com:')) {
      cleanUrl = `https://github.com/${cleanUrl.slice(15)}`;
    }
    if (!cleanUrl.startsWith('http://') && !cleanUrl.startsWith('https://')) {
      cleanUrl = `https://github.com/${cleanUrl.replace(/^\/+/, '')}`;
    }

    const url = new URL(cleanUrl);
    if (!url.hostname.includes('github.com')) {
      return null;
    }

    const segments = url.pathname.split('/').filter(Boolean);
    if (segments.length < 2) return null;

    const owner = segments[0];
    const repo = segments[1].replace(/\.git$/, '');
    let branch = 'main';
    let subpath = '';

    if (segments.length >= 4 && (segments[2] === 'tree' || segments[2] === 'blob')) {
      branch = decodeURIComponent(segments[3]);
      if (segments.length > 4) {
        subpath = segments.slice(4).map(decodeURIComponent).join('/');
      }
    }

    // Clean subpath from trailing/leading slashes
    subpath = subpath.replace(/^\/+|\/+$/g, '');

    return {
      owner,
      repo,
      branch,
      subpath,
      canonicalUrl: `https://github.com/${owner}/${repo}${subpath ? `/tree/${branch}/${subpath}` : ''}`
    };
  } catch (_e) {
    return null;
  }
}

/**
 * Resolves the actual default branch if not specified or fallback needed.
 */
async function resolveDefaultBranch(owner: string, repo: string): Promise<string> {
  try {
    const res = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, {
      headers: { Accept: 'application/vnd.github.v3+json' }
    });
    if (res.ok) {
      const data = await res.json();
      if (data && typeof data.default_branch === 'string' && data.default_branch) {
        return data.default_branch;
      }
    }
  } catch (_e) {
    // ignore
  }
  return 'main';
}

/**
 * Fetches the recursive Git tree from GitHub REST API, filtering to .gpx files.
 */
export async function fetchGithubGpxTree(
  target: ParsedGithubTarget,
  forceRefresh = false
): Promise<GithubRepoTreeResult> {
  const cacheKey = `${target.owner}/${target.repo}@${target.branch}::${target.subpath}`;

  if (!forceRefresh) {
    const cached = treeCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < DEFAULT_CACHE_TTL_MS) {
      return cached.data;
    }
  }

  // 1. First attempt with specified branch
  let branchToUse = target.branch;
  let treeApiUrl = `https://api.github.com/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}/git/trees/${encodeURIComponent(branchToUse)}?recursive=1`;

  let res = await fetch(treeApiUrl, {
    headers: { Accept: 'application/vnd.github.v3+json' }
  });

  // If 404 and branch was default 'main', try 'master' or resolve actual default branch
  if (!res.ok && res.status === 404 && target.branch === 'main') {
    const defaultBranch = await resolveDefaultBranch(target.owner, target.repo);
    if (defaultBranch && defaultBranch !== 'main') {
      branchToUse = defaultBranch;
      treeApiUrl = `https://api.github.com/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}/git/trees/${encodeURIComponent(branchToUse)}?recursive=1`;
      res = await fetch(treeApiUrl, {
        headers: { Accept: 'application/vnd.github.v3+json' }
      });
    }
  }

  if (!res.ok) {
    if (res.status === 403) {
      throw new Error('RATE_LIMIT');
    }
    if (res.status === 404) {
      throw new Error('NOT_FOUND');
    }
    throw new Error(`GITHUB_ERROR_${res.status}`);
  }

  const payload = await res.json();
  const rawTree: Array<{ path: string; mode: string; type: string; size?: number }> = Array.isArray(payload?.tree)
    ? payload.tree
    : [];

  const normalizedSubpath = target.subpath.toLowerCase().replace(/^\/+|\/+$/g, '');
  const gpxFiles: GithubGpxFileItem[] = [];
  const folderSet = new Set<string>();

  for (const item of rawTree) {
    if (item.type !== 'blob' || !item.path.toLowerCase().endsWith('.gpx')) {
      continue;
    }

    const itemPathLower = item.path.toLowerCase();
    if (normalizedSubpath) {
      if (itemPathLower !== normalizedSubpath && !itemPathLower.startsWith(normalizedSubpath + '/')) {
        continue;
      }
    }

    const segments = item.path.split('/');
    const fileName = segments[segments.length - 1];
    const directory = segments.slice(0, -1).join('/');

    // Relative directory under the requested subpath
    let relativeDirectory = '';
    if (normalizedSubpath && directory.toLowerCase().startsWith(normalizedSubpath)) {
      relativeDirectory = directory.slice(target.subpath.length).replace(/^\/+/, '');
    } else {
      relativeDirectory = directory;
    }

    // Leaf folder name only (e.g. "Warszawa_GPX" instead of "HoryzontGPX/Warszawa_GPX")
    const leafSegment = relativeDirectory
      ? relativeDirectory.split('/').filter(Boolean).pop()
      : (directory ? directory.split('/').filter(Boolean).pop() : '');
    const folderName = leafSegment || 'Repozytorium tras';

    if (relativeDirectory) {
      folderSet.add(relativeDirectory);
    } else if (directory) {
      folderSet.add(directory);
    }

    const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}/${encodeURIComponent(branchToUse)}/${item.path}`;

    gpxFiles.push({
      id: `${target.owner}/${target.repo}:${item.path}`,
      path: item.path,
      name: fileName,
      title: fileName.replace(/\.gpx$/i, '').replace(/[_-]+/g, ' '),
      directory,
      relativeDirectory,
      folderName,
      sizeBytes: typeof item.size === 'number' ? item.size : 0,
      rawUrl
    });
  }

  // Sort files naturally by folder, then by name
  gpxFiles.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: 'base' }));

  const result: GithubRepoTreeResult = {
    target: { ...target, branch: branchToUse },
    files: gpxFiles,
    folders: Array.from(folderSet).sort()
  };

  treeCache.set(cacheKey, { timestamp: Date.now(), data: result });
  return result;
}

/**
 * Fetches raw GPX content from raw.githubusercontent.com (no rate limits, CORS enabled)
 * with local session caching.
 */
export async function fetchRawGpxFile(rawUrl: string): Promise<string> {
  const cached = gpxContentCache.get(rawUrl);
  if (cached) return cached;

  const res = await fetch(rawUrl);
  if (!res.ok) {
    throw new Error(`Failed to fetch GPX content (${res.status})`);
  }
  const content = await res.text();
  gpxContentCache.set(rawUrl, content);
  return content;
}

/**
 * Batch fetches multiple GPX files with concurrency control and progress tracking.
 */
export async function batchFetchGpxFiles(
  items: GithubGpxFileItem[],
  onProgress?: (loaded: number, total: number) => void
): Promise<Array<{ item: GithubGpxFileItem; content: string }>> {
  const total = items.length;
  let loaded = 0;
  const results: Array<{ item: GithubGpxFileItem; content: string }> = [];

  // Batch in concurrency chunks of 4 to stay fast and avoid browser socket thrashing
  const CHUNK_SIZE = 4;
  for (let i = 0; i < items.length; i += CHUNK_SIZE) {
    const chunk = items.slice(i, i + CHUNK_SIZE);
    const chunkPromises = chunk.map(async (item) => {
      try {
        const content = await fetchRawGpxFile(item.rawUrl);
        results.push({ item, content });
      } catch (err) {
        console.warn(`Failed to fetch GPX item ${item.path}:`, err);
      } finally {
        loaded++;
        if (onProgress) {
          onProgress(loaded, total);
        }
      }
    });
    await Promise.all(chunkPromises);
  }

  return results;
}

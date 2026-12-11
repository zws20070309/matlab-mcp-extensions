function restore_checkpoint(snapshot)
%RESTORE_CHECKPOINT Reload a base-workspace snapshot (latest, or a chosen one).
%   snapshot='' (default) loads <extensions>\checkpoint.mat, the newest
%   snapshot. Otherwise pass a timestamp stamp (yyyyMMdd_HHmmss, as reported by
%   the listing below) or a negative index into the history (-1 = newest,
%   -2 = one before that, ...), and the matching archive from
%   <extensions>\checkpoint_history\ is loaded instead. Existing base variables
%   with the same names are overwritten. Variables the snapshot deliberately
%   skipped (graphics objects, oversized arrays) are reported, not lost silently.

if nargin < 1, snapshot = ''; end
snapshot = strtrim(mcp_str(snapshot));
chkPath = fullfile(mcp_ext_root(), 'checkpoint.mat');
hd = fullfile(mcp_ext_root(), 'checkpoint_history');
hist = dir(fullfile(hd, 'checkpoint_*.mat'));
if ~isempty(hist)
    [~, ord] = sort([hist.datenum], 'descend');
    hist = hist(ord);
end
if ~isempty(snapshot) && ~strcmp(snapshot, 'latest')
    chosen = '';
    idx = str2double(snapshot);
    if ~isnan(idx) && idx < 0 && ~isempty(hist)
        j = min(numel(hist), -idx);
        chosen = fullfile(hd, hist(j).name);
    else
        for k = 1:numel(hist)
            if contains(hist(k).name, snapshot)
                chosen = fullfile(hd, hist(k).name);
                break
            end
        end
    end
    if isempty(chosen)
        fprintf('no snapshot matching "%s". Available (newest first):\n', snapshot);
        for k = 1:min(numel(hist), 20)
            fprintf('  index=%d  stamp=%s  (%s)\n', -k, stamp_from_name(hist(k).name), hist(k).date);
        end
        error('restore_checkpoint:noMatch', '[restore_checkpoint:noMatch] No snapshot matching: %s', snapshot);
    end
    chkPath = chosen;
end
if ~exist(chkPath, 'file')
    error('restore_checkpoint:notFound', ...
        'No checkpoint file at %s. Enable checkpoints with enable_checkpoint first.', chkPath);
end
fprintf('source: %s\n', chkPath);
S = load(chkPath);
mcp_tool_log('restore_checkpoint', chkPath);
fields = fieldnames(S);
restored = 0;
failed = {};
savedAt = '';
skipped = {};
for k = 1:numel(fields)
    name = fields{k};
    if strcmp(name, 'mcpCheckpointMeta')
        m = S.mcpCheckpointMeta;
        if isfield(m, 'savedAt')
            savedAt = char(string(m.savedAt));
        end
        if isfield(m, 'skipped') && ~isempty(m.skipped)
            skipped = m.skipped;
        end
        continue
    end
    try
        assignin('base', name, S.(name));
        restored = restored + 1;
    catch e
        failed{end+1} = sprintf('%s(%s)', name, e.message); %#ok<AGROW>
    end
end

if isempty(savedAt)
    fprintf('restored %d variable(s) from a snapshot with no recorded timestamp\n', restored);
else
    ageTxt = '';
    try
        dt = datetime('now') - datetime(savedAt, 'InputFormat', 'yyyy-MM-dd HH:mm:ss');
        % seconds(dt), not dt.Seconds: 'Seconds' is also a duration METHOD name,
        % so dot-indexing raises MATLAB:duration:IllegalDotMethod. That silently
        % swallowed this field until QA caught the age never being printed.
        ageTxt = sprintf(' (%.0f s ago)', seconds(dt));
    catch e
        ageTxt = sprintf(' (age unavailable: %s)', e.message);
    end
    fprintf('restored %d variable(s) from snapshot taken at %s%s\n', ...
        restored, savedAt, ageTxt);
end
if ~isempty(skipped)
    fprintf('not in snapshot (skipped at capture time): %s\n', strjoin(skipped, ', '));
end
if ~isempty(failed)
    fprintf('failed to restore: %s\n', strjoin(failed, ', '));
end

% Restoring 0 variables is usually a surprise, not an intent: the checkpoint
% timer can snapshot a just-cleared workspace before the user restores it, so
% the "latest" file is empty while an older archive still holds the data.
% Report the newest non-empty archive instead of leaving the caller to guess.
if restored == 0
    [j, stampTxt, savedTxt, nvars] = newest_nonempty_snapshot(hist, hd);
    if j > 0
        fprintf(['WARNING: the restored snapshot contains 0 variable(s). ' ...
            'Newest non-empty snapshot: index=-%d stamp=%s taken at %s (%d variable(s)).\n'], ...
            j, stampTxt, savedTxt, nvars);
        fprintf(['         If you cleared the workspace on purpose, ignore this. ' ...
            'Otherwise restore that snapshot, or disable the timer ' ...
            '(enable_checkpoint("0")) before clearing.\n']);
    else
        fprintf(['WARNING: the restored snapshot contains 0 variable(s) and history ' ...
            'has no non-empty snapshot.\n']);
    end
end

% Report the timer state as it actually is. The previous build printed
% "the checkpoint timer died with the previous session" unconditionally, which
% was false whenever MATLAB had not been restarted (verified: it fired twice in
% a session that was never restarted).
tm = timerfindall('Name', 'MCPCheckpointTimer');
if isempty(tm)
    fprintf('timer: not armed. Snapshots stop here; call enable_checkpoint to resume.\n');
else
    running = strcmp(cellstr(string({tm.Running})), 'on');
    if any(running)
        j = find(running, 1);
        fprintf('timer: armed and running (period %g s). No action needed.\n', tm(j).Period);
    else
        fprintf('timer: present but stopped. Call enable_checkpoint to re-arm it.\n');
    end
end
fprintf(['history: %d archived snapshot(s) in %s (newest 20 kept). ' ...
    'Pass snapshot=-N or a stamp to recover an older state.\n'], ...
    numel(hist), hd);
end

function s = stamp_from_name(name)
% Extract yyyyMMdd_HHmmss from checkpoint_<stamp>.mat. The previous build used
% regexp(...,'once') without 'match', which returns the MATCH START INDEX (12),
% so the listing printed stamp=12 for every row (实测 2026-12-11).
tok = regexp(name, '\d{8}_\d{6}', 'match', 'once');
if isempty(tok)
    s = name;
else
    s = tok;
end
end

function [idx, stamp, savedAt, nvars] = newest_nonempty_snapshot(hist, hd)
% Newest archive whose metadata records at least one variable.
idx = 0;
stamp = '';
savedAt = '';
nvars = 0;
for k = 1:numel(hist)
    try
        m = load(fullfile(hd, hist(k).name), 'mcpCheckpointMeta');
        if ~isfield(m, 'mcpCheckpointMeta')
            continue
        end
        meta = m.mcpCheckpointMeta;
        vars = {};
        if isfield(meta, 'variables')
            vars = meta.variables;
        end
        if ischar(vars) || isstring(vars)
            vars = cellstr(vars);
        end
        if isempty(vars)
            continue
        end
        idx = k;
        nvars = numel(vars);
        if isfield(meta, 'stamp')
            stamp = char(string(meta.stamp));
        else
            stamp = stamp_from_name(hist(k).name);
        end
        if isfield(meta, 'savedAt')
            savedAt = char(string(meta.savedAt));
        else
            savedAt = char(string(hist(k).date));
        end
        return
    catch
        % A corrupt archive must not hide the rest of the history.
    end
end
end

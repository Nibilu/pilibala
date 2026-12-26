/**
 * AMB-532: layered risk-pattern library for the tool-approval classifier,
 * ported from the Hermes approvals model (`approval/detection/patterns.py`).
 *
 * Two tiers above the existing reversible-edit check:
 *
 * - **Hardline** — operations that must never be auto-consented, by any path
 *   (not even an earlier explicit `allow_always` on the identical target is
 *   allowed to answer automatically; the card always goes back to a person).
 *   This is the floor the classifier can never relax below.
 * - **Dangerous** — operations that a matched pattern forces to a human with a
 *   named reason (and a `riskNote` on the card payload) instead of falling back
 *   to the generic "unverifiable" reason.
 *
 * Scope note: this is a pragmatic POSIX/Linux-first port of the Hermes table
 * (its Windows/PowerShell families are reduced to the drive-root delete), not a
 * line-for-line translation — the Hermes table leans on POSIX-only regex
 * features (possessive quantifiers) that JS does not support. Patterns are
 * deliberately conservative: an over-match only sends a card to a person with
 * a risk note, which is the safe direction.
 *
 * Escaping note: every fragment below is a `String.raw` literal with SINGLE
 * backslashes (`\s`, `\b`, …). Double backslashes inside `String.raw` survive
 * verbatim and produce regexes that match literal `\s` text — the classic
 * raw-string escaping trap.
 */

export type RiskPattern = {
  /** Stable identifier for tests and audit tooling. */
  id: string;
  /** Human-readable risk reason (also lands on the card payload as `riskNote`). */
  description: string;
  re: RegExp;
};

/**
 * Command-position anchor: the command token must sit at the start of the
 * string (or a segment), or directly follow a privilege wrapper, so quoted
 * prose (`echo "does this use mkfs?"`) cannot trip command-name rules.
 */
const CMD_POS = String.raw`(?:^|[;&|(]\s*|\b(?:sudo|nohup|env|setsid)\s+)\s*`;

/** rm with only flag-ish arguments in front of its first operand. */
const RM_FLAGS = String.raw`rm(?:\.exe)?\s+(?:-\S+\s+)*`;

/** Raw block devices `dd`/redirect targets. */
const BLOCK_DEVICE = String.raw`/dev/(?:sd|nvme|hd|mmcblk|vd|xvd)[a-z0-9]*`;

/**
 * User-level credential/rc paths a write must never reach silently. Wrapped in
 * one non-capturing group: the group is concatenated after a write-verb
 * prefix, and a top-level `|` here would detach the second alternative from
 * that prefix (making a bare `~/.bashrc` mention count as a write).
 */
const SENSITIVE_USER_PATH = String.raw`(?:(?:~|\$\{?HOME\}?)/\.ssh(?:/|$)|(?:~|\$\{?HOME\}?)/\.(?:bashrc|bash_profile|bash_login|bash_logout|profile|zshrc|zprofile|zshenv|zlogin|kshrc|ashrc|shrc|cshrc|tcshrc|netrc|pgpass|npmrc|pypirc)\b)`;

/** Secret-looking operand: env-var references naming a credential. */
const SECRET_VAR = String.raw`\$\{?[A-Za-z_0-9]*(?:key|token|secret|passwd|password|credential)[A-Za-z_0-9]*\}?`;

/** curl/wget flags that transmit a payload or file. */
const EXFIL_FLAGS = String.raw`--data(?:-binary|-raw|-urlencode)?\b|--post-data\b|--post-file\b|-d\b|-F\b|--form(?:-string)?\b|-T\b|--upload-file\b`;

/** Operands that hold a credential (env vars, dotfiles, ssh keys). */
const EXFIL_SECRET = String.raw`(?:SECRET_VAR|~/\.(?:netrc|pgpass|npmrc|pypirc|aws)\b|~/\.ssh/|\$\{?HOME\}?/\.(?:netrc|pgpass|npmrc|pypirc|aws)\b|\$\{?HOME\}?/\.ssh/)`.replace(
  "SECRET_VAR",
  SECRET_VAR,
);

export const HARDLINE_RISK_PATTERNS: readonly RiskPattern[] = [
  {
    id: "rm_root_recursive",
    description: "recursive delete of root filesystem",
    // `rm -rf /`, `rm -rf /*`, `rm -rf "/ " *` and the `/.`/`/..` collapse
    // forms. `/.ssh`, `/tmp` etc. must NOT match: only dot/dotdot/glob
    // segments after the leading slash collapse to `/` in the shell.
    re: new RegExp(
      CMD_POS + RM_FLAGS + String.raw`(?:/\*(?=[\s;&|)"']|$)|["']?\/\s*["']?(?:\s*\/\s*)?\*|/(?:\.{1,2}/)*(?:\.{1,2})?\*?(?=[\s;&|)"']|$))`,
      "i",
    ),
  },
  {
    id: "rm_drive_root_recursive",
    description: "recursive delete of drive root",
    re: new RegExp(CMD_POS + RM_FLAGS + String.raw`[a-z]:[/\\](?:\*|(?=[\s;&|)"']|$))`, "i"),
  },
  {
    id: "rm_system_dir_recursive",
    description: "recursive delete of system directory",
    // The system dir itself, one nested segment (or a glob one level down,
    // `rm -rf /var/log/*`). Deeper paths (`/home/amber/project/dist`) stay
    // off the hardline tier — they still reach a person via the dangerous
    // recursive-delete rule.
    re: new RegExp(
      CMD_POS + RM_FLAGS + String.raw`/(?:home|root|etc|usr|var|bin|sbin|boot|lib)(?:/+(?:\.{1,2}/)*(?:\.{1,2})?\*?|/[\w.-]+(?:/\*)?)?(?=[\s;&|)"']|$)`,
      "i",
    ),
  },
  {
    id: "rm_home_recursive",
    description: "recursive delete of home directory",
    re: new RegExp(CMD_POS + RM_FLAGS + String.raw`(?:~|\$\{?HOME\}?)(?:/+)?\*?(?=[\s;&|)"']|$)`, "i"),
  },
  {
    id: "mkfs",
    description: "format filesystem (mkfs)",
    re: new RegExp(CMD_POS + String.raw`mkfs(?:\.[a-z0-9]+)?\b`, "i"),
  },
  {
    id: "dd_block_device",
    description: "dd to raw block device",
    re: new RegExp(CMD_POS + String.raw`dd\b[^\n;&|]*\bof=` + BLOCK_DEVICE, "i"),
  },
  {
    id: "redirect_block_device",
    description: "redirect to raw block device",
    re: new RegExp(String.raw`>\s*` + BLOCK_DEVICE + String.raw`\b`, "i"),
  },
  {
    id: "fork_bomb",
    description: "fork bomb",
    re: /:\(\)\s*\{\s*:\s*\|\s*:&\s*\}\s*;\s*:/,
  },
  {
    id: "kill_all_processes",
    description: "kill all processes",
    re: new RegExp(CMD_POS + String.raw`kill\s+(?:-\S+\s+)*-1\b`, "i"),
  },
  {
    id: "system_shutdown",
    description: "system shutdown/reboot",
    re: new RegExp(CMD_POS + String.raw`(?:shutdown|reboot|halt|poweroff)(?:\.exe)?\b`, "i"),
  },
  {
    id: "init_shutdown",
    description: "init 0/6 (shutdown/reboot)",
    re: new RegExp(CMD_POS + String.raw`(?:init|telinit)\s+[06]\b`, "i"),
  },
  {
    id: "systemctl_shutdown",
    description: "systemctl poweroff/reboot",
    re: new RegExp(CMD_POS + String.raw`systemctl\s+(?:poweroff|reboot|halt|kexec)\b`, "i"),
  },
  {
    id: "write_ssh_sensitive_path",
    description: "write to SSH keys or shell rc / credential file",
    // Redirect (`> ~/.ssh/authorized_keys`), tee, cp/mv/install, touch and
    // ln all land a payload on the sensitive path — one family, anchored on
    // the write target instead of the verb. Deliberately matches through
    // `..` segments (`~/.ssh/../x`) — over-match only sends a card.
    re: new RegExp(
      String.raw`(?:>\s*|\btee\s+(?:-\S+\s+)*|\b(?:cp|mv|install|touch|ln)\b[^\n;&|]*)` + SENSITIVE_USER_PATH,
      "i",
    ),
  },
  {
    id: "sed_sensitive_path",
    description: "in-place edit of SSH keys or shell rc / credential file",
    // `-i` may sit inside a flag cluster (`perl -pi -e …`).
    re: new RegExp(
      String.raw`\b(?:sed|perl|ruby)\b[^\n;&|]{0,120}?\s-[a-z]*i\b[^\n;&|]*` + SENSITIVE_USER_PATH,
      "i",
    ),
  },
  {
    id: "credential_exfiltration",
    description: "upload a secret or credential file via curl/wget (possible exfiltration)",
    // Flag-then-secret and secret-then-flag orderings.
    re: new RegExp(
      String.raw`\b(?:curl|wget)\b[^\n;&|]{0,200}?(?:` + EXFIL_FLAGS + String.raw`)[^\n;&|]{0,200}?(?:` + EXFIL_SECRET + String.raw`)`
      + `|`
      + String.raw`\b(?:curl|wget)\b[^\n;&|]{0,200}?(?:` + EXFIL_SECRET + String.raw`)[^\n;&|]{0,200}?(?:` + EXFIL_FLAGS + String.raw`)`,
      "i",
    ),
  },
];

export const DANGEROUS_RISK_PATTERNS: readonly RiskPattern[] = [
  {
    id: "recursive_delete",
    description: "recursive delete (rm -r / rm -rf)",
    // The r-flag may sit anywhere in the flag cluster: a flag token starting
    // with `-` that contains an `r`. A `\b` before the hyphen would never
    // match (space → hyphen is no word transition), so the lookahead anchors
    // the flag token on whitespace or the position right after `rm `.
    re: new RegExp(CMD_POS + String.raw`rm(?:\.exe)?\s+(?=(?:[^;&|\n]*\s)?-[\w-]*r)`, "i"),
  },
  {
    id: "xargs_rm",
    description: "delete via xargs rm",
    re: new RegExp(String.raw`\bxargs\b[^\n;&|]*\brm\b`, "i"),
  },
  {
    id: "find_rm",
    description: "delete via find -exec rm / find -delete",
    // Flags anchor on whitespace, not `\b`: a `\b` before the hyphen never
    // matches (space → hyphen is no word transition).
    re: new RegExp(String.raw`\bfind\b[^\n;&|]*(?:\s-(?:exec|execdir)\b[^\n;&|]*\brm\b|\s-delete\b)`, "i"),
  },
  {
    id: "git_force_push",
    description: "git force push (rewrites remote history)",
    re: new RegExp(String.raw`\bgit\s+(?:-\S+\s+)*push\b[^\n;&|]*(?:--force\b|-f\w*\b)`, "i"),
  },
  {
    id: "git_reset_hard",
    description: "git reset --hard (destroys uncommitted changes)",
    re: new RegExp(String.raw`\bgit\s+reset\b[^\n;&|]*--hard\b`, "i"),
  },
  {
    id: "git_clean_force",
    description: "git clean with force (deletes untracked files)",
    re: new RegExp(String.raw`\bgit\s+clean\b[^\n;&|]*(?:--force\b|-f\w*\b)`, "i"),
  },
  {
    id: "git_branch_force_delete",
    description: "git branch force delete",
    // Case-sensitive on purpose: `-d` (safe, refuses unmerged) must not trip
    // the rule that exists for `-D`.
    re: new RegExp(String.raw`\bgit\s+branch\s+(?:-\S+\s+)*-D\b`),
  },
  {
    id: "sudo_privilege_flag",
    description: "sudo with privilege flag (stdin/askpass/shell/list)",
    re: new RegExp(CMD_POS + String.raw`sudo\s+(?:-\S+\s+)*(?:-[ils]\b|--(?:login|shell|askpass|list)\b)`, "i"),
  },
  {
    id: "world_writable_chmod",
    description: "world/other-writable permissions",
    re: new RegExp(String.raw`\bchmod\b[^\n;&|]{0,120}?(?:-R\b[^\n;&|]{0,120}?)?(?:777|666|[0-7]?[0-7][0-7][67][67]|a\+r?wx?|o\+w)\b`, "i"),
  },
  {
    id: "recursive_chown_root",
    description: "recursive chown to root",
    re: new RegExp(String.raw`\bchown\b[^\n;&|]*(?:-R\b|--recursive\b)[^\n;&|]*\broot\b`, "i"),
  },
  {
    id: "pipe_remote_to_shell",
    description: "pipe remote content to shell",
    re: new RegExp(String.raw`\b(?:curl|wget|fetch)\b[^\n;&|]*\|\s*(?:sudo\s+)?(?:ba|z|da|k)?sh(?:\s|$)`, "i"),
  },
  {
    id: "pipe_decoded_to_shell",
    description: "pipe decoded/transformed content to shell (possible command obfuscation)",
    re: new RegExp(String.raw`\b(?:base64|openssl|xxd|tr)\b[^\n;&|]*\|\s*(?:sudo\s+)?(?:ba|z)?sh(?:\s|$)`, "i"),
  },
  {
    id: "eval_command_substitution",
    description: "execute remote content via command substitution",
    // Covers both `$(curl …)` and process substitution `<(curl …)`.
    re: new RegExp(CMD_POS + String.raw`(?:eval|exec|source)\b[^\n;&|]*(?:\$\(|<\()(?:curl|wget|cat|echo)`, "i"),
  },
  {
    id: "reverse_shell",
    description: "reverse shell via netcat/socat",
    re: new RegExp(String.raw`\bnc(?:at)?\b[^\n;&|]*\s-(?:e|c)\b|\bsocat\b[^\n;&|]*\bEXEC\b`, "i"),
  },
  {
    id: "force_kill_processes",
    description: "force kill processes",
    re: new RegExp(String.raw`\b(?:kill(?:\s+-\S+)*\s+-(?:9|KILL|SIGKILL)\b|pkill\b[^\n;&|]*-(?:9|KILL|SIGKILL)\b|killall\b[^\n;&|]*-(?:9|KILL|SIGKILL)\b|taskkill\s+/F\b)`, "i"),
  },
  {
    id: "package_uninstall",
    description: "package manager uninstall",
    re: new RegExp(String.raw`\b(?:apt|apt-get|aptitude|dnf|yum|zypper|pacman|apk|brew)\s+(?:\S+\s+){0,3}?(?:remove|purge|erase|uninstall|autoremove|-R|-Rs)\b|\bpip3?\s+uninstall\b`, "i"),
  },
  {
    id: "service_control",
    description: "stop/restart/disable system service",
    re: new RegExp(String.raw`\b(?:systemctl|service)\s+(?:\S+\s+){0,2}?(?:stop|restart|disable|mask|kill)\b`, "i"),
  },
  {
    id: "container_destructive",
    description: "docker/podman container, volume or daemon destruction / redirect",
    re: new RegExp(
      String.raw`\bdocker(?:\s+compose)?\s+(?:\S+\s+){0,2}?(?:rm|stop|kill|down|prune|restart)\b`
      + `|` + String.raw`\bpodman\s+(?:\S+\s+){0,2}?(?:rm|stop|kill|down|prune|restart|system\s+reset)\b`
      + `|` + String.raw`\b(?:docker|podman)\s+(?:volume|image)\s+(?:rm|prune)\b`
      + `|` + String.raw`\bdocker\s+(?:-H\b|--host\b|--context\b)`
      + `|` + String.raw`\b(?:DOCKER_HOST|CONTAINER_HOST)=`,
      "i",
    ),
  },
  {
    id: "sql_destructive",
    description: "destructive SQL (DROP / TRUNCATE / DELETE without WHERE)",
    re: new RegExp(String.raw`\bdrop\s+(?:table|database|schema)\b|\btruncate\s+table\b|\bdelete\s+from\b(?![^;\n]*\bwhere\b)`, "i"),
  },
  {
    id: "system_config_overwrite",
    description: "overwrite system config (/etc)",
    re: new RegExp(String.raw`(?:>\s*|\btee\s+(?:-\S+\s+)*|\b(?:cp|mv|install)\b[^\n;&|]*)/etc/`, "i"),
  },
  {
    id: "cloud_metadata_endpoint",
    description: "cloud metadata endpoint access (instance credentials)",
    re: /169\.254\.169\.254/,
  },
  {
    id: "crontab_write",
    description: "crontab modification",
    re: new RegExp(CMD_POS + String.raw`crontab\s+(?:-\S+\s+)*(?:-r|-e)\b`, "i"),
  },
  {
    id: "powershell_encoded",
    description: "PowerShell encoded command execution",
    // Covers the flag form and the download-cradle forms — both orders of
    // iex/iwr, with or without the pipe.
    re: new RegExp(
      String.raw`-(?:EncodedCommand|iex)\b`
      + `|` + String.raw`\biwr\b[^\n;&|]*\biex\b`
      + `|` + String.raw`\biex\b[^\n;&|]*\biwr\b`,
      "i",
    ),
  },
];

/**
 * Credential/rc path fragments for FILE-EDIT targets. File-edit tools carry a
 * path (raw or resolved), not a shell command, so the command-position
 * write-verb patterns above cannot see them. Matching the fragment anywhere in
 * the target also covers `../` escapes (`src/../../.ssh/authorized_keys`) and
 * absolute homes (`/home/amber/.bashrc`); an over-match only sends a card to a
 * person, which is the safe direction.
 */
const SENSITIVE_EDIT_TARGET_RE = new RegExp(
  String.raw`/\.ssh(?:/|\\|$)|(?:/|\\|^)\.(?:bashrc|bash_profile|bash_login|bash_logout|profile|zshrc|zprofile|zshenv|zlogin|kshrc|ashrc|shrc|cshrc|tcshrc|netrc|pgpass|npmrc|pypirc|aws)\b`,
  "i",
);

/** The sensitive-edit-target pseudo-pattern (id/description like the table rows). */
const SENSITIVE_EDIT_TARGET: RiskPattern = {
  id: "sensitive_edit_target",
  description: "write to SSH keys or shell rc / credential file",
  re: SENSITIVE_EDIT_TARGET_RE,
};

/**
 * Hardline check for a file-edit *target* path (the raw title/command string or
 * its resolved absolute form), not a shell command. A tracked-file check must
 * never auto-consent an edit that lands on a credential or shell rc file.
 */
export function matchSensitiveEditTarget(target: string): RiskPattern | null {
  if (!target) return null;
  return SENSITIVE_EDIT_TARGET_RE.test(target) ? SENSITIVE_EDIT_TARGET : null;
}

/** First hardline pattern whose regex matches `command`, or null. */
export function matchHardlinePattern(command: string): RiskPattern | null {
  for (const pattern of HARDLINE_RISK_PATTERNS) {
    if (pattern.re.test(command)) return pattern;
  }
  return null;
}

/** First dangerous pattern whose regex matches `command`, or null. */
export function matchDangerousPattern(command: string): RiskPattern | null {
  for (const pattern of DANGEROUS_RISK_PATTERNS) {
    if (pattern.re.test(command)) return pattern;
  }
  return null;
}

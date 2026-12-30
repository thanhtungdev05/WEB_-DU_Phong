<?php
declare(strict_types=1);

/**
 * Security & contract tests for direct email login (@gmail.com, @fpt.net, @fpt.com)
 * on top of Ver2.1 RBAC and session handling.
 */

class DirectLoginTestException extends RuntimeException
{
    public int $statusCode;
    public string $errorCode;

    public function __construct(int $statusCode, string $errorCode, string $message)
    {
        parent::__construct($message);
        $this->statusCode = $statusCode;
        $this->errorCode = $errorCode;
    }
}

function assert_true(bool $cond, string $msg): void
{
    if (!$cond) {
        throw new RuntimeException("Assertion failed: $msg");
    }
}

function assert_same(mixed $expected, mixed $actual, string $msg): void
{
    if ($expected !== $actual) {
        throw new RuntimeException("Assertion failed ($msg): expected " . var_export($expected, true) . ", got " . var_export($actual, true));
    }
}

function extract_php_function(string $source, string $fnName): string
{
    if (!preg_match('/function\s+' . preg_quote($fnName, '/') . '\s*\(/', $source, $m, PREG_OFFSET_CAPTURE)) {
        throw new RuntimeException("Function $fnName not found");
    }
    $start = (int)$m[0][1];
    $braceStart = strpos($source, '{', $start);
    if ($braceStart === false) {
        throw new RuntimeException("Opening brace not found for $fnName");
    }
    $depth = 0;
    $inSingle = false;
    $inDouble = false;
    $escape = false;
    $len = strlen($source);
    for ($i = $braceStart; $i < $len; $i++) {
        $ch = $source[$i];
        if ($escape) {
            $escape = false;
            continue;
        }
        if ($ch === '\\' && ($inSingle || $inDouble)) {
            $escape = true;
            continue;
        }
        if ($ch === "'" && !$inDouble) {
            $inSingle = !$inSingle;
            continue;
        }
        if ($ch === '"' && !$inSingle) {
            $inDouble = !$inDouble;
            continue;
        }
        if (!$inSingle && !$inDouble) {
            if ($ch === '{') {
                $depth++;
            } elseif ($ch === '}') {
                $depth--;
                if ($depth === 0) {
                    return substr($source, $start, $i - $start + 1);
                }
            }
        }
    }
    throw new RuntimeException("Unclosed braces for $fnName");
}

$root = dirname(__DIR__);
$apiPhp = (string)file_get_contents($root . '/api/index.php');
$loginHtml = (string)file_get_contents($root . '/login/index.html');
$loginJs = (string)file_get_contents($root . '/login/app.js');

const USER_COLUMNS = 'user_id, email, role, display_name';

function fail(int $status, string $code, string $message): never
{
    throw new DirectLoginTestException($status, $code, $message);
}

function normalize_email(string $email): string
{
    return strtolower(trim($email));
}

function database_boolean(mixed $value): bool
{
    if (is_bool($value)) {
        return $value;
    }
    if (is_int($value)) {
        return $value !== 0;
    }
    return in_array(strtolower(trim((string)$value)), ['1', 't', 'true', 'y', 'yes', 'on'], true);
}

function user_is_access_blocked(?array $row): bool
{
    return $row !== null && database_boolean($row['is_access_blocked'] ?? false);
}

class InMemoryAuthStore
{
    /** @var array<string, array<string, mixed>> */
    public array $users = [];
    public int $seq = 1;
}

$GLOBALS['auth_store'] = new InMemoryAuthStore();
$GLOBALS['auth_store']->users['admin@fpt.com'] = [
    'user_id' => '00000000-0000-0000-0000-000000000010',
    'email' => 'admin@fpt.com',
    'role' => 'ADMIN',
    'role_name' => 'Quản trị',
    'is_admin' => true,
    'display_name' => 'Admin Official',
    'employee_source' => 'hr_import',
    'is_terminated' => false,
    'is_access_blocked' => false,
];
$GLOBALS['auth_store']->users['terminated@fpt.net'] = [
    'user_id' => '00000000-0000-0000-0000-000000000011',
    'email' => 'terminated@fpt.net',
    'role' => 'KTV',
    'display_name' => 'Old KTV',
    'employee_source' => 'hr_import',
    'is_terminated' => true,
    'is_access_blocked' => false,
];
$GLOBALS['auth_store']->users['blocked@gmail.com'] = [
    'user_id' => '00000000-0000-0000-0000-000000000012',
    'email' => 'blocked@gmail.com',
    'role' => 'KTV',
    'display_name' => 'Blocked KTV',
    'employee_source' => null,
    'is_terminated' => false,
    'is_access_blocked' => true,
];

function find_user(string $email, bool $authorizationOnly = false): ?array
{
    return $GLOBALS['auth_store']->users[normalize_email($email)] ?? null;
}

class FakeAuthStmt
{
    private string $sql;
    private ?array $lastRow = null;

    public function __construct(string $sql)
    {
        $this->sql = $sql;
    }

    public function execute(array $params = []): bool
    {
        /** @var InMemoryAuthStore $store */
        $store = $GLOBALS['auth_store'];
        if (str_contains($this->sql, 'UPDATE users')) {
            $uid = (string)($params['user_id'] ?? '');
            $rosterDn = (string)($params['roster_display_name'] ?? '');
            $directDn = (string)($params['direct_display_name'] ?? '');
            foreach ($store->users as $email => $row) {
                if ($row['user_id'] === $uid) {
                    if ($row['employee_source'] !== null) {
                        $row['display_name'] = $row['display_name'] ?: ($rosterDn !== '' ? $rosterDn : null);
                    } else {
                        $row['display_name'] = $directDn !== '' ? $directDn : $row['display_name'];
                    }
                    $store->users[$email] = $row;
                    $this->lastRow = $row;
                    return true;
                }
            }
            $this->lastRow = null;
            return true;
        }
        if (str_contains($this->sql, 'INSERT INTO users')) {
            assert_true(str_contains($this->sql, "'KTV'"), 'INSERT INTO users must hardcode KTV role');
            $email = normalize_email((string)($params['email'] ?? ''));
            $dn = (string)($params['display_name'] ?? '');
            $row = [
                'user_id' => sprintf('00000000-0000-0000-0000-%012d', ++$store->seq),
                'email' => $email,
                'role' => 'KTV',
                'role_name' => 'KTV',
                'is_admin' => false,
                'display_name' => $dn,
                'employee_source' => null,
                'is_terminated' => false,
                'is_access_blocked' => false,
            ];
            $store->users[$email] = $row;
            $this->lastRow = $row;
            return true;
        }
        return false;
    }

    public function fetch(): mixed
    {
        return $this->lastRow ?? false;
    }
}

class FakeAuthDb
{
    public function prepare(string $sql): FakeAuthStmt
    {
        return new FakeAuthStmt($sql);
    }
}

function db(): FakeAuthDb
{
    return new FakeAuthDb();
}

eval(extract_php_function($apiPhp, 'login_or_register_fpt_user'));

// 1. Valid domains create KTV user and normalize email/whitespace
foreach ([
    ['  NewUser.KTV@GMAIL.COM ', '  Nguyen   Van A  ', 'newuser.ktv@gmail.com', 'Nguyen Van A'],
    ['tech1@fpt.net', null, 'tech1@fpt.net', 'tech1'],
    ['staff@fpt.com', '', 'staff@fpt.com', 'staff'],
] as [$inEmail, $inName, $expEmail, $expName]) {
    $u = login_or_register_fpt_user($inEmail, $inName);
    assert_same($expEmail, $u['email'], 'Normalized email');
    assert_same('KTV', $u['role'], 'New direct user must be KTV');
    assert_same($expName, $u['display_name'], 'Display name fallback/sanitization');
}

// 2. Existing non-roster user can update display name; HR roster user keeps official name and ADMIN role
$uUpdated = login_or_register_fpt_user('tech1@fpt.net', 'Tran Van B');
assert_same('Tran Van B', $uUpdated['display_name'], 'Non-roster display_name updated');

$adminUser = login_or_register_fpt_user('ADMIN@FPT.COM', 'Attempted Override');
assert_same('ADMIN', $adminUser['role'], 'Existing ADMIN role preserved');
assert_true(!empty($adminUser['is_admin']), 'Joined role metadata preserved');
assert_same('Admin Official', $adminUser['display_name'], 'HR roster display_name must not be overwritten');

// 3. Invalid domains fail 400
foreach (['user@yahoo.com', 'user@fpt.com.vn', 'invalid', ''] as $badEmail) {
    $caught = null;
    try {
        login_or_register_fpt_user($badEmail, 'Tester');
    } catch (DirectLoginTestException $e) {
        $caught = $e;
    }
    assert_true($caught !== null, "Invalid email '$badEmail' must fail");
    assert_same(400, $caught->statusCode, "Invalid email '$badEmail' status");
    assert_same('auth/invalid-email', $caught->errorCode, "Invalid email '$badEmail' code");
}

// 4. Terminated and blocked accounts fail 403
foreach (['terminated@fpt.net', 'blocked@gmail.com'] as $deniedEmail) {
    $caught = null;
    try {
        login_or_register_fpt_user($deniedEmail, 'Any Name');
    } catch (DirectLoginTestException $e) {
        $caught = $e;
    }
    assert_true($caught !== null, "Denied email '$deniedEmail' must fail");
    assert_same(403, $caught->statusCode, "Denied email '$deniedEmail' status");
    assert_same('auth/account-inactive', $caught->errorCode, "Denied email '$deniedEmail' code");
}

// 5. Contract assertions on api/index.php, login/index.html, and login/app.js
assert_true(str_contains($apiPhp, "if (\$action === 'login' && \$method === 'POST')"), 'POST /auth/login handler present');
assert_true(str_contains($apiPhp, "session_regenerate_id(true);"), 'Session regeneration present on login');
assert_true(str_contains($apiPhp, "record_login_log(\$user, 'fpt_direct_login');"), 'Direct login audit log present');
assert_true(str_contains($apiPhp, "in_array(\$action, ['register', 'send-verification', 'verify', 'password-reset', 'reset-password'], true)"), 'Password register/reset stays disabled');
assert_true(str_contains($loginHtml, 'id="fpt-login-form"'), 'login/index.html renders direct email form');
assert_true(str_contains($loginHtml, 'class="iam-fallback-wrap" style="display: none;"'), 'IAM button hidden behind fallback wrap');
assert_true(str_contains($loginJs, "redirect.startsWith('/') && !redirect.startsWith('//')"), 'login/app.js guards redirect target');

echo "ALL_DIRECT_EMAIL_LOGIN_TESTS_PASSED\n";

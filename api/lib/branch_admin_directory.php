<?php

declare(strict_types=1);

/**
 * Branch Admin Directory management, XLSX import/preview parser,
 * and automatic synchronization with HR roster imports and user_admin_scopes.
 *
 * When migration 079 (branch_admin_directory table) is not yet applied on DB,
 * local dev/preview safely uses temp/local_branch_admin_directory.json without
 * modifying remote PostgreSQL/Neon schemas or tables.
 */

const DIRECTORY_EXCLUDED_BRANCH_CODES = ['HO', 'TINPNC'];
const DIRECTORY_PROTECTED_ROLES = ['SUPER_ADMIN', 'ADMIN', 'ADMIN_FTC'];
const DIRECTORY_ALLOWED_SOURCES = ['directory_import', 'roster_import', 'manual'];

const DIRECTORY_PROMOTED_TITLE_KEYWORDS = [
    'giam doc',
    'pho giam doc',
    'truong phong',
    'pho phong',
    'quan ly user',
    'doi truong',
];

function directory_local_store_path(): string
{
    return dirname(__DIR__, 2) . DIRECTORY_SEPARATOR . 'temp' . DIRECTORY_SEPARATOR . 'local_branch_admin_directory.json';
}

function directory_storage_mode(PDO $pdo): string
{
    $flags = rbac_schema_flags($pdo);
    if (!empty($flags['has_branch_admin_directory'])) {
        return 'postgres';
    }
    if ((function_exists('dev_bypass_enabled') && dev_bypass_enabled()) || PHP_SAPI === 'cli') {
        return 'local_preview';
    }
    throw new RuntimeException('Bảng branch_admin_directory chưa được khởi tạo (cần chạy migration 079).', 503);
}

function directory_normalize_vietnamese(?string $value): string
{
    static $cache = [];
    $text = trim((string) $value);
    if ($text === '') {
        return '';
    }
    if (isset($cache[$text])) {
        return $cache[$text];
    }
    $originalKey = $text;
    if (class_exists(Normalizer::class)) {
        $normalized = Normalizer::normalize($text, Normalizer::FORM_C);
        if (is_string($normalized) && $normalized !== '') {
            $text = $normalized;
        }
    }
    // Strip combining diacritic marks (NFD remnants such as "Pho\u{0301}") before transliteration.
    $text = preg_replace('/\p{Mn}+/u', '', $text) ?? $text;
    $map = [
        'à'=>'a','á'=>'a','ạ'=>'a','ả'=>'a','ã'=>'a','â'=>'a','ầ'=>'a','ấ'=>'a','ậ'=>'a','ẩ'=>'a','ẫ'=>'a','ă'=>'a','ằ'=>'a','ắ'=>'a','ặ'=>'a','ẳ'=>'a','ẵ'=>'a',
        'À'=>'a','Á'=>'a','Ạ'=>'a','Ả'=>'a','Ã'=>'a','Â'=>'a','Ầ'=>'a','Ấ'=>'a','Ậ'=>'a','Ẩ'=>'a','Ẫ'=>'a','Ă'=>'a','Ằ'=>'a','Ắ'=>'a','Ặ'=>'a','Ẳ'=>'a','Ẵ'=>'a',
        'è'=>'e','é'=>'e','ẹ'=>'e','ẻ'=>'e','ẽ'=>'e','ê'=>'e','ề'=>'e','ế'=>'e','ệ'=>'e','ể'=>'e','ễ'=>'e',
        'È'=>'e','É'=>'e','Ẹ'=>'e','Ẻ'=>'e','Ẽ'=>'e','Ê'=>'e','Ề'=>'e','Ế'=>'e','Ệ'=>'e','Ể'=>'e','Ễ'=>'e',
        'ì'=>'i','í'=>'i','ị'=>'i','ỉ'=>'i','ĩ'=>'i',
        'Ì'=>'i','Í'=>'i','Ị'=>'i','Ỉ'=>'i','Ĩ'=>'i',
        'ò'=>'o','ó'=>'o','ọ'=>'o','ỏ'=>'o','õ'=>'o','ô'=>'o','ồ'=>'o','ố'=>'o','ộ'=>'o','ổ'=>'o','ỗ'=>'o','ơ'=>'o','ờ'=>'o','ớ'=>'o','ợ'=>'o','ở'=>'o','ỡ'=>'o',
        'Ò'=>'o','Ó'=>'o','Ọ'=>'o','Ỏ'=>'o','Õ'=>'o','Ô'=>'o','Ồ'=>'o','Ố'=>'o','Ộ'=>'o','Ổ'=>'o','Ỗ'=>'o','Ơ'=>'o','Ờ'=>'o','Ớ'=>'o','Ợ'=>'o','Ở'=>'o','Ỡ'=>'o',
        'ù'=>'u','ú'=>'u','ụ'=>'u','ủ'=>'u','ũ'=>'u','ư'=>'u','ừ'=>'u','ứ'=>'u','ự'=>'u','ử'=>'u','ữ'=>'u',
        'Ù'=>'u','Ú'=>'u','Ụ'=>'u','Ủ'=>'u','Ũ'=>'u','Ư'=>'u','Ừ'=>'u','Ứ'=>'u','Ự'=>'u','Ử'=>'u','Ữ'=>'u',
        'ỳ'=>'y','ý'=>'y','ỵ'=>'y','ỷ'=>'y','ỹ'=>'y',
        'Ỳ'=>'y','Ý'=>'y','Ỵ'=>'y','Ỷ'=>'y','Ỹ'=>'y',
        'đ'=>'d','Đ'=>'d',
    ];
    $text = strtr($text, $map);
    $text = strtolower($text);
    $text = preg_replace('/[^a-z0-9]+/', ' ', $text) ?? $text;
    $result = trim($text);
    if (count($cache) < 4000) {
        $cache[$originalKey] = $result;
    }
    return $result;
}

function directory_is_test_title(?string $title, ?string $name = null): bool
{
    foreach ([$title, $name] as $candidate) {
        $norm = directory_normalize_vietnamese($candidate);
        if ($norm === '') {
            continue;
        }
        if (str_contains($norm, 'nhan su test') || preg_match('/\btest\b/', $norm)) {
            return true;
        }
    }
    return false;
}

function directory_is_branch_admin_title(?string $title, ?string $name = null): bool
{
    if (directory_is_test_title($title, $name)) {
        return false;
    }
    $norm = directory_normalize_vietnamese($title);
    if ($norm === '') {
        return false;
    }
    foreach (DIRECTORY_PROMOTED_TITLE_KEYWORDS as $keyword) {
        if (str_contains($norm, $keyword)) {
            return true;
        }
    }
    return false;
}

function directory_extract_branch_code_from_unit(?string $unitCode, ?string $regionCode = null): string
{
    $uc = strtoupper(trim((string) $unitCode));
    if ($uc === '') {
        return '';
    }
    $rc = strtoupper(trim((string) $regionCode));
    if (
        in_array($rc, RBAC_SOC_REGION_CODES, true)
        || str_starts_with($uc, 'SOC')
        || str_starts_with($uc, 'PSOC')
        || str_starts_with($uc, 'TSOC')
    ) {
        return $uc;
    }

    $base = preg_replace('/USR\d*$/', '', $uc) ?? $uc;
    if (preg_match('/^TIN\d+$/', $base)) {
        return $base;
    }
    if (strlen($base) >= 4 && ($base[0] === 'T' || $base[0] === 'P')) {
        $base = substr($base, 1);
    }
    if (preg_match('/^([A-Z]{3})\d+$/', $base, $matches)) {
        return $matches[1];
    }
    return $base;
}

function directory_load_active_org_units(PDO $pdo): array
{
    $stmt = $pdo->query(
        <<<'SQL'
        SELECT unit.unit_id,
               unit.unit_code,
               unit.unit_name,
               region.region_id,
               region.region_code,
               region.region_name
          FROM org_units unit
          JOIN regions region ON region.region_id = unit.region_id
         WHERE unit.is_active = TRUE
           AND region.is_active = TRUE
         ORDER BY region.region_code ASC, unit.unit_code ASC
        SQL
    );
    return $stmt ? $stmt->fetchAll(PDO::FETCH_ASSOC) : [];
}

function directory_resolve_branch_units(?PDO $pdo, string $branchCode, ?array $unitCache = null): array
{
    $code = strtoupper(trim($branchCode));
    if ($code === '' || in_array($code, DIRECTORY_EXCLUDED_BRANCH_CODES, true)) {
        return [];
    }
    if ($unitCache !== null) {
        $units = $unitCache;
    } elseif ($pdo !== null) {
        $units = directory_load_active_org_units($pdo);
    } else {
        return [];
    }
    $matched = [];
    if ($code === 'SOC') {
        foreach ($units as $unit) {
            $regionCode = strtoupper(trim((string) ($unit['region_code'] ?? '')));
            if (in_array($regionCode, RBAC_SOC_REGION_CODES, true)) {
                $matched[] = $unit;
            }
        }
        return $matched;
    }
    if (in_array($code, ['TSOC', 'PSOC'], true)) {
        foreach ($units as $unit) {
            $regionCode = strtoupper(trim((string) ($unit['region_code'] ?? '')));
            if ($regionCode === $code) {
                $matched[] = $unit;
            }
        }
        return $matched;
    }
    $pattern = '/^[TP]?' . preg_quote($code, '/') . '(?:$|USR|\d)/';
    foreach ($units as $unit) {
        $unitCode = strtoupper(trim((string) ($unit['unit_code'] ?? '')));
        if ($unitCode === '') {
            continue;
        }
        $extracted = directory_extract_branch_code_from_unit($unitCode, (string) ($unit['region_code'] ?? ''));
        if ($unitCode === $code || $extracted === $code || preg_match($pattern, $unitCode)) {
            $matched[] = $unit;
        }
    }
    return $matched;
}

function directory_list_valid_branches(PDO $pdo, ?array $unitCache = null): array
{
    $units = $unitCache ?? directory_load_active_org_units($pdo);
    $groups = [];
    $socUnitCodes = [];
    foreach ($units as $unit) {
        $unitCode = strtoupper(trim((string) ($unit['unit_code'] ?? '')));
        $regionCode = strtoupper(trim((string) ($unit['region_code'] ?? '')));
        if ($unitCode === '') {
            continue;
        }
        if (in_array($regionCode, RBAC_SOC_REGION_CODES, true)) {
            $socUnitCodes[] = $unitCode;
        }
        $branchCode = directory_extract_branch_code_from_unit($unitCode, $regionCode);
        if ($branchCode === '' || in_array($branchCode, DIRECTORY_EXCLUDED_BRANCH_CODES, true)) {
            continue;
        }
        if (!isset($groups[$branchCode])) {
            $groups[$branchCode] = [
                'branch_code' => $branchCode,
                'region_code' => $regionCode,
                'region_name' => (string) ($unit['region_name'] ?? $regionCode),
                'unit_codes' => [],
                'unit_count' => 0,
            ];
        }
        $groups[$branchCode]['unit_codes'][] = $unitCode;
        $groups[$branchCode]['unit_count']++;
    }
    if ($socUnitCodes && !isset($groups['SOC'])) {
        $uniqueSocCodes = array_values(array_unique($socUnitCodes));
        sort($uniqueSocCodes);
        $groups['SOC'] = [
            'branch_code' => 'SOC',
            'region_code' => 'SOC',
            'region_name' => 'SOC (Toàn khối)',
            'unit_codes' => $uniqueSocCodes,
            'unit_count' => count($uniqueSocCodes),
        ];
    }
    ksort($groups);
    foreach ($groups as &$group) {
        $group['unit_codes'] = array_values(array_unique($group['unit_codes']));
        $sampleUnits = implode(', ', array_slice($group['unit_codes'], 0, 3));
        $extra = count($group['unit_codes']) - 3;
        $group['label'] = $group['branch_code']
            . ' (' . $group['region_name'] . ' — '
            . $sampleUnits . ($extra > 0 ? " +{$extra}" : '')
            . ')';
    }
    unset($group);
    return array_values($groups);
}

function directory_parse_boolean(mixed $value, bool $default = true): bool
{
    if (is_bool($value)) {
        return $value;
    }
    if (is_int($value)) {
        return $value === 1;
    }
    $text = strtoupper(trim((string) $value));
    if ($text === '') {
        return $default;
    }
    if (in_array($text, ['0', 'FALSE', 'F', 'NO', 'N', 'OFF', 'INACTIVE', 'NGUNG', 'DA NGHI'], true)) {
        return false;
    }
    return in_array($text, ['1', 'TRUE', 'T', 'YES', 'Y', 'ON', 'ACTIVE', 'HOAT DONG'], true)
        ? true
        : $default;
}

function directory_header_field(string $headerText): ?string
{
    $norm = directory_normalize_vietnamese($headerText);
    if ($norm === '') {
        return null;
    }
    $aliases = [
        'id' => 'external_id',
        'ma' => 'external_id',
        'ma id' => 'external_id',
        'ma nv' => 'external_id',
        'ma nhan vien' => 'external_id',
        'empl id' => 'external_id',
        'employee id' => 'external_id',
        'external id' => 'external_id',
        'khu vuc' => 'branch_code',
        'chi nhanh' => 'branch_code',
        'ma chi nhanh' => 'branch_code',
        'branch' => 'branch_code',
        'branch code' => 'branch_code',
        'don vi' => 'branch_code',
        'ho ten' => 'full_name',
        'ho va ten' => 'full_name',
        'ten' => 'full_name',
        'name' => 'full_name',
        'full name' => 'full_name',
        'chuc vu' => 'job_title',
        'chuc danh' => 'job_title',
        'vi tri' => 'job_title',
        'job title' => 'job_title',
        'job title vn' => 'job_title',
        'email' => 'email',
        'isactive' => 'is_active',
        'is active' => 'is_active',
        'trang thai' => 'is_active',
        'active' => 'is_active',
    ];
    return $aliases[$norm] ?? null;
}

function directory_detect_xlsx_type(string $path): string
{
    if (!class_exists(ZipArchive::class)) {
        return 'hr_roster';
    }
    $zip = new ZipArchive();
    if ($zip->open($path) !== true) {
        return 'hr_roster';
    }
    try {
        $sheets = ktv_roster_workbook_sheets($zip);
        if (!$sheets) {
            return 'hr_roster';
        }
        $sheetPath = (string) ($sheets[0]['path'] ?? '');
        $sheetXml = $zip->getFromName($sheetPath);
        if ($sheetXml === false) {
            return 'hr_roster';
        }
        $reader = new XMLReader();
        if (!$reader->XML($sheetXml, null, LIBXML_NONET | LIBXML_COMPACT)) {
            unset($sheetXml);
            return 'hr_roster';
        }
        $rawRows = [];
        $neededSharedIndices = [];
        $maxNeededSharedIndex = -1;
        $inspectedRows = 0;
        try {
            while ($reader->read()) {
                if ($reader->nodeType !== XMLReader::ELEMENT || $reader->localName !== 'row') {
                    continue;
                }
                $rowNumber = (int) ($reader->getAttribute('r') ?: ($inspectedRows + 1));
                $inspectedRows++;
                if ($rowNumber > 15 || $inspectedRows > 15) {
                    break;
                }
                $cells = [];
                if (!$reader->isEmptyElement) {
                    $rowDepth = $reader->depth;
                    while ($reader->read() && !($reader->nodeType === XMLReader::END_ELEMENT && $reader->localName === 'row' && $reader->depth === $rowDepth)) {
                        if ($reader->nodeType !== XMLReader::ELEMENT || $reader->localName !== 'c') {
                            continue;
                        }
                        $type = (string) $reader->getAttribute('t');
                        $rawVal = '';
                        if (!$reader->isEmptyElement) {
                            $cellDepth = $reader->depth;
                            while ($reader->read() && !($reader->nodeType === XMLReader::END_ELEMENT && $reader->localName === 'c' && $reader->depth === $cellDepth)) {
                                if ($reader->nodeType === XMLReader::ELEMENT && $reader->localName === 'v') {
                                    $rawVal = $reader->readString();
                                } elseif ($reader->nodeType === XMLReader::ELEMENT && $reader->localName === 't') {
                                    $rawVal .= $reader->readString();
                                }
                            }
                        }
                        if ($type === 's' && $rawVal !== '') {
                            $idx = (int) $rawVal;
                            $neededSharedIndices[$idx] = true;
                            if ($idx > $maxNeededSharedIndex) {
                                $maxNeededSharedIndex = $idx;
                            }
                            $cells[] = ['s', $idx];
                        } elseif ($type === 'b') {
                            $cells[] = ['l', $rawVal === '1' ? 'TRUE' : 'FALSE'];
                        } else {
                            $cells[] = ['l', $rawVal];
                        }
                    }
                }
                $rawRows[$rowNumber] = $cells;
            }
        } finally {
            $reader->close();
            unset($sheetXml);
        }

        // Read only shared strings up to the highest index referenced in rows 1..15.
        $partialStrings = [];
        if ($maxNeededSharedIndex >= 0) {
            $ssXml = $zip->getFromName('xl/sharedStrings.xml');
            if ($ssXml !== false) {
                $ssReader = new XMLReader();
                if ($ssReader->XML($ssXml, null, LIBXML_NONET | LIBXML_COMPACT)) {
                    $ssIdx = 0;
                    try {
                        while ($ssReader->read()) {
                            if ($ssReader->nodeType !== XMLReader::ELEMENT || $ssReader->localName !== 'si') {
                                continue;
                            }
                            if (isset($neededSharedIndices[$ssIdx])) {
                                $text = '';
                                if (!$ssReader->isEmptyElement) {
                                    $siDepth = $ssReader->depth;
                                    while ($ssReader->read() && !($ssReader->nodeType === XMLReader::END_ELEMENT && $ssReader->localName === 'si' && $ssReader->depth === $siDepth)) {
                                        if ($ssReader->nodeType === XMLReader::ELEMENT && $ssReader->localName === 't') {
                                            $text .= $ssReader->readString();
                                        }
                                    }
                                }
                                $partialStrings[$ssIdx] = $text;
                            }
                            $ssIdx++;
                            if ($ssIdx > $maxNeededSharedIndex) {
                                break;
                            }
                        }
                    } finally {
                        $ssReader->close();
                        unset($ssXml);
                    }
                }
            }
        }

        $firstRowDirFields = [];
        foreach ($rawRows as $rowNumber => $cells) {
            $rowNorms = [];
            $rowDirFields = [];
            foreach ($cells as [$kind, $payload]) {
                $val = $kind === 's' ? ($partialStrings[$payload] ?? '') : (string) $payload;
                $trimmed = trim($val);
                if ($trimmed === '') {
                    continue;
                }
                $norm = directory_normalize_vietnamese($trimmed);
                $rowNorms[$norm] = true;
                $dirField = directory_header_field($trimmed);
                if ($dirField !== null) {
                    $rowDirFields[$dirField] = true;
                }
            }
            if (
                isset($rowNorms['parent department'])
                || isset($rowNorms['parent dept'])
                || isset($rowNorms['child department 1'])
                || isset($rowNorms['child department 2'])
                || isset($rowNorms['ghi chu xep lop'])
                || isset($rowNorms['department level 1'])
                || isset($rowNorms['phong ban cap 1'])
                || isset($rowNorms['department level 2'])
                || isset($rowNorms['phong ban cap 2'])
                || isset($rowNorms['business email'])
                || isset($rowNorms['email cong viec'])
            ) {
                return 'hr_roster';
            }
            if ($rowNumber === 1) {
                $firstRowDirFields = $rowDirFields;
            }
        }
        if (isset($firstRowDirFields['branch_code']) && isset($firstRowDirFields['full_name']) && isset($firstRowDirFields['email'])) {
            return 'branch_directory';
        }
        return 'hr_roster';
    } catch (Throwable) {
        return 'hr_roster';
    } finally {
        $zip->close();
    }
}

function parse_branch_admin_directory_xlsx(string $path, ?PDO $pdo = null): array
{
    if (!class_exists(ZipArchive::class)) {
        throw new RuntimeException('ZipArchive extension is required to import XLSX workbooks.');
    }
    $zip = new ZipArchive();
    if ($zip->open($path) !== true) {
        throw new RuntimeException('Unable to open Branch Admin Directory workbook.');
    }

    try {
        $sharedStrings = ktv_roster_shared_strings($zip);
        $sheets = ktv_roster_workbook_sheets($zip);
        $targetSheet = $sheets[0];
        $sheetPath = (string) ($targetSheet['path'] ?? '');
        $sheetXml = $zip->getFromName($sheetPath);
        if ($sheetXml === false) {
            throw new RuntimeException('Unable to read directory worksheet XML.');
        }

        $document = ktv_roster_xml_document($sheetXml, 'directory worksheet');
        $xpath = new DOMXPath($document);
        $rowNodes = $xpath->query('/*[local-name()="worksheet"]/*[local-name()="sheetData"]/*[local-name()="row"]');
        if ($rowNodes === false || $rowNodes->length < 2) {
            throw new RuntimeException('File danh bạ không có dữ liệu.');
        }

        $headerColumnMap = [];
        $rawHeaders = [];
        $parsedRows = [];
        $errors = [];
        $skippedExcluded = [];
        $deduplicated = [];
        $unitCache = $pdo ? directory_load_active_org_units($pdo) : null;

        $rowIndex = 0;
        foreach ($rowNodes as $rowNode) {
            if (!$rowNode instanceof DOMElement) {
                continue;
            }
            $rowNumber = (int) $rowNode->getAttribute('r');
            if ($rowNumber <= 0) {
                $rowNumber = $rowIndex + 1;
            }
            $cells = [];
            foreach ($rowNode->getElementsByTagName('c') as $cellNode) {
                if (!$cellNode instanceof DOMElement) {
                    continue;
                }
                $ref = $cellNode->getAttribute('r');
                $colIdx = $ref !== '' ? ktv_roster_column_index($ref) : count($cells);
                $cells[$colIdx] = trim(ktv_roster_cell_value($cellNode, $sharedStrings));
            }

            if ($rowIndex === 0) {
                foreach ($cells as $colIdx => $text) {
                    $rawHeaders[] = $text;
                    $field = directory_header_field($text);
                    if ($field !== null && !isset($headerColumnMap[$field])) {
                        $headerColumnMap[$field] = $colIdx;
                    }
                }
                foreach (['branch_code', 'full_name', 'email'] as $requiredField) {
                    if (!isset($headerColumnMap[$requiredField])) {
                        throw new RuntimeException('File danh bạ thiếu cột bắt buộc (Khu vực/Chi nhánh, Họ tên, Email).');
                    }
                }
                $rowIndex++;
                continue;
            }

            $externalId = isset($headerColumnMap['external_id']) ? trim((string) ($cells[$headerColumnMap['external_id']] ?? '')) : '';
            $branchCode = strtoupper(trim((string) ($cells[$headerColumnMap['branch_code']] ?? '')));
            $fullName = trim((string) ($cells[$headerColumnMap['full_name']] ?? ''));
            $jobTitle = isset($headerColumnMap['job_title']) ? trim((string) ($cells[$headerColumnMap['job_title']] ?? '')) : '';
            $email = strtolower(trim((string) ($cells[$headerColumnMap['email']] ?? '')));
            $rawActive = isset($headerColumnMap['is_active']) ? ($cells[$headerColumnMap['is_active']] ?? 'TRUE') : 'TRUE';
            $isActive = directory_parse_boolean($rawActive, true);

            if ($branchCode === '' && $fullName === '' && $email === '' && $jobTitle === '') {
                $rowIndex++;
                continue;
            }

            if (in_array($branchCode, DIRECTORY_EXCLUDED_BRANCH_CODES, true)) {
                $skippedExcluded[] = [
                    'row' => $rowNumber,
                    'branch_code' => $branchCode,
                    'full_name' => $fullName,
                    'email' => $email,
                    'reason' => 'Bỏ qua mã cấp khối/test (HO/TINPNC)',
                ];
                $rowIndex++;
                continue;
            }

            if (directory_is_test_title($jobTitle, $fullName)) {
                $skippedExcluded[] = [
                    'row' => $rowNumber,
                    'branch_code' => $branchCode,
                    'full_name' => $fullName,
                    'email' => $email,
                    'reason' => 'Bỏ qua tài khoản test',
                ];
                $rowIndex++;
                continue;
            }

            if ($branchCode === '') {
                $errors[] = ['row' => $rowNumber, 'email' => $email, 'message' => 'Thiếu mã chi nhánh (Khu vực).'];
                $rowIndex++;
                continue;
            }
            if ($fullName === '') {
                $errors[] = ['row' => $rowNumber, 'email' => $email, 'message' => 'Thiếu họ tên nhân sự.'];
                $rowIndex++;
                continue;
            }
            if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
                $errors[] = ['row' => $rowNumber, 'email' => $email, 'message' => "Email không hợp lệ: {$email}"];
                $rowIndex++;
                continue;
            }

            if ($unitCache !== null) {
                $resolvedUnits = directory_resolve_branch_units($pdo, $branchCode, $unitCache);
                if (!$resolvedUnits) {
                    $errors[] = [
                        'row' => $rowNumber,
                        'email' => $email,
                        'message' => "Mã chi nhánh '{$branchCode}' chưa khớp đơn vị nào trong hệ thống.",
                    ];
                    $rowIndex++;
                    continue;
                }
            }

            $key = $email . '|' . $branchCode;
            $entry = [
                'external_id' => $externalId !== '' ? mb_substr($externalId, 0, 64, 'UTF-8') : null,
                'branch_code' => mb_substr($branchCode, 0, 64, 'UTF-8'),
                'full_name' => mb_substr($fullName, 0, 255, 'UTF-8'),
                'job_title' => $jobTitle !== '' ? mb_substr($jobTitle, 0, 255, 'UTF-8') : null,
                'email' => mb_substr($email, 0, 255, 'UTF-8'),
                'is_active' => $isActive,
                'source' => 'directory_import',
                'source_row' => $rowNumber,
            ];

            if (isset($parsedRows[$key])) {
                $existing = $parsedRows[$key];
                $mergedActive = $existing['is_active'] || $entry['is_active'];
                if ($entry['is_active'] && !$existing['is_active']) {
                    $parsedRows[$key] = $entry;
                } else {
                    $parsedRows[$key]['is_active'] = $mergedActive;
                    if ($parsedRows[$key]['external_id'] === null && $entry['external_id'] !== null) {
                        $parsedRows[$key]['external_id'] = $entry['external_id'];
                    }
                    if ($parsedRows[$key]['job_title'] === null && $entry['job_title'] !== null) {
                        $parsedRows[$key]['job_title'] = $entry['job_title'];
                    }
                }
                $deduplicated[] = [
                    'row' => $rowNumber,
                    'branch_code' => $branchCode,
                    'email' => $email,
                    'full_name' => $fullName,
                    'kept_active' => $mergedActive,
                ];
            } else {
                $parsedRows[$key] = $entry;
            }

            $rowIndex++;
        }

        return [
            'headers' => $rawHeaders,
            'rows' => array_values($parsedRows),
            'errors' => $errors,
            'skipped_excluded' => $skippedExcluded,
            'deduplicated' => $deduplicated,
            'total_rows' => max(0, $rowIndex - 1),
        ];
    } finally {
        $zip->close();
    }
}

function directory_generate_uuid_v4(): string
{
    $bytes = random_bytes(16);
    $bytes[6] = chr((ord($bytes[6]) & 0x0f) | 0x40);
    $bytes[8] = chr((ord($bytes[8]) & 0x3f) | 0x80);
    $hex = bin2hex($bytes);
    return sprintf(
        '%s-%s-%s-%s-%s',
        substr($hex, 0, 8),
        substr($hex, 8, 4),
        substr($hex, 12, 4),
        substr($hex, 16, 4),
        substr($hex, 20, 12)
    );
}

function directory_local_read_all(): array
{
    $path = directory_local_store_path();
    if (!is_file($path)) {
        return ['items' => [], 'updated_at' => null];
    }
    $fp = @fopen($path, 'rb');
    if (!$fp) {
        return ['items' => [], 'updated_at' => null];
    }
    try {
        flock($fp, LOCK_SH);
        $raw = stream_get_contents($fp);
        flock($fp, LOCK_UN);
    } finally {
        fclose($fp);
    }
    $decoded = is_string($raw) && $raw !== '' ? json_decode($raw, true) : null;
    if (!is_array($decoded) || !is_array($decoded['items'] ?? null)) {
        return ['items' => [], 'updated_at' => null];
    }
    return $decoded;
}

function directory_local_write_all(array $items): void
{
    $path = directory_local_store_path();
    $dir = dirname($path);
    if (!is_dir($dir)) {
        mkdir($dir, 0775, true);
    }
    $payload = json_encode([
        'updated_at' => gmdate('c'),
        'items' => array_values($items),
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    $fp = fopen($path, 'c+b');
    if (!$fp) {
        throw new RuntimeException('Không thể lưu dữ liệu xem trước Danh bạ tại local.');
    }
    try {
        if (!flock($fp, LOCK_EX)) {
            throw new RuntimeException('Không thể khóa file lưu Danh bạ local.');
        }
        ftruncate($fp, 0);
        rewind($fp);
        fwrite($fp, (string) $payload);
        fflush($fp);
        flock($fp, LOCK_UN);
    } finally {
        fclose($fp);
    }
}

function directory_normalize_item_response(array $row, ?array $branchLookup = null): array
{
    $branchCode = strtoupper(trim((string) ($row['branch_code'] ?? '')));
    $branchMeta = $branchLookup[$branchCode] ?? null;
    return [
        'directory_id' => (string) ($row['directory_id'] ?? ''),
        'external_id' => isset($row['external_id']) && trim((string) $row['external_id']) !== '' ? (string) $row['external_id'] : null,
        'branch_code' => $branchCode,
        'branch_label' => $branchMeta['label'] ?? $branchCode,
        'region_code' => $branchMeta['region_code'] ?? ($row['region_code'] ?? null),
        'region_name' => $branchMeta['region_name'] ?? ($row['region_name'] ?? null),
        'unit_count' => (int) ($branchMeta['unit_count'] ?? 0),
        'full_name' => (string) ($row['full_name'] ?? ''),
        'job_title' => isset($row['job_title']) && trim((string) $row['job_title']) !== '' ? (string) $row['job_title'] : null,
        'email' => strtolower(trim((string) ($row['email'] ?? ''))),
        'is_active' => directory_parse_boolean($row['is_active'] ?? true, true),
        'source' => (string) ($row['source'] ?? 'manual'),
        'user_id' => !empty($row['user_id']) ? (string) $row['user_id'] : null,
        'user_role' => isset($row['user_role']) ? (string) $row['user_role'] : null,
        'created_at' => $row['created_at'] ?? null,
        'updated_at' => $row['updated_at'] ?? null,
    ];
}

function directory_load_all_entries(PDO $pdo): array
{
    if (directory_storage_mode($pdo) === 'local_preview') {
        $store = directory_local_read_all();
        return $store['items'];
    }
    $stmt = $pdo->query(
        <<<'SQL'
        SELECT d.directory_id, d.external_id, d.branch_code, d.full_name, d.job_title,
               d.email, d.is_active, d.source, d.user_id, d.created_at, d.updated_at,
               u.role AS user_role
          FROM branch_admin_directory d
          LEFT JOIN users u ON LOWER(u.email) = LOWER(d.email)
         ORDER BY d.is_active DESC, UPPER(d.branch_code) ASC, d.full_name ASC, LOWER(d.email) ASC
        SQL
    );
    return $stmt ? $stmt->fetchAll(PDO::FETCH_ASSOC) : [];
}

function directory_list(PDO $pdo, array $filters = []): array
{
    $mode = directory_storage_mode($pdo);
    $unitCache = directory_load_active_org_units($pdo);
    $branches = directory_list_valid_branches($pdo, $unitCache);
    $branchLookup = [];
    foreach ($branches as $b) {
        $branchLookup[$b['branch_code']] = $b;
    }

    $rawEntries = directory_load_all_entries($pdo);
    $allNormalized = array_map(
        static fn (array $r): array => directory_normalize_item_response($r, $branchLookup),
        $rawEntries
    );

    $activeCount = 0;
    $inactiveCount = 0;
    $activeBranches = [];
    foreach ($allNormalized as $entry) {
        if ($entry['is_active']) {
            $activeCount++;
            if ($entry['branch_code'] !== '') {
                $activeBranches[$entry['branch_code']] = true;
            }
        } else {
            $inactiveCount++;
        }
    }

    $q = directory_normalize_vietnamese((string) ($filters['q'] ?? $filters['search'] ?? ''));
    $branchFilter = strtoupper(trim((string) ($filters['branch'] ?? '')));
    $statusFilter = strtolower(trim((string) ($filters['status'] ?? '')));
    $sourceFilter = strtolower(trim((string) ($filters['source'] ?? '')));

    $filtered = array_values(array_filter($allNormalized, static function (array $item) use ($q, $branchFilter, $statusFilter, $sourceFilter): bool {
        if ($branchFilter !== '' && $item['branch_code'] !== $branchFilter) {
            return false;
        }
        if ($statusFilter === 'active' && !$item['is_active']) {
            return false;
        }
        if ($statusFilter === 'inactive' && $item['is_active']) {
            return false;
        }
        if ($sourceFilter !== '' && $item['source'] !== $sourceFilter) {
            return false;
        }
        if ($q !== '') {
            $haystack = directory_normalize_vietnamese(
                implode(' ', [
                    $item['external_id'] ?? '',
                    $item['branch_code'],
                    $item['full_name'],
                    $item['job_title'] ?? '',
                    $item['email'],
                ])
            );
            $rawEmail = strtolower($item['email']);
            if (!str_contains($haystack, $q) && !str_contains($rawEmail, strtolower(trim($q)))) {
                return false;
            }
        }
        return true;
    }));

    usort($filtered, static function (array $a, array $b): int {
        if ($a['is_active'] !== $b['is_active']) {
            return $a['is_active'] ? -1 : 1;
        }
        $cmpBranch = strcmp($a['branch_code'], $b['branch_code']);
        if ($cmpBranch !== 0) {
            return $cmpBranch;
        }
        $cmpName = strcasecmp($a['full_name'], $b['full_name']);
        if ($cmpName !== 0) {
            return $cmpName;
        }
        return strcmp($a['email'], $b['email']);
    });

    $page = max(1, (int) ($filters['page'] ?? 1));
    $pageSize = max(1, min(200, (int) ($filters['pageSize'] ?? 50)));
    $total = count($filtered);
    $offset = ($page - 1) * $pageSize;
    $pageItems = array_slice($filtered, $offset, $pageSize);

    return [
        'items' => $pageItems,
        'total' => $total,
        'page' => $page,
        'page_size' => $pageSize,
        'pageSize' => $pageSize,
        'stats' => [
            'total' => count($allNormalized),
            'active' => $activeCount,
            'inactive' => $inactiveCount,
            'branch_count' => count($activeBranches),
        ],
        'branches' => $branches,
        'storage_mode' => $mode,
        'storageMode' => $mode,
    ];
}

function directory_sync_user_role_and_scopes(PDO $pdo, string $email, ?array $unitCache = null): array
{
    $normalizedEmail = strtolower(trim($email));
    if ($normalizedEmail === '' || directory_storage_mode($pdo) !== 'postgres') {
        return ['synced' => false, 'reason' => 'not_postgres'];
    }

    $unitCache ??= directory_load_active_org_units($pdo);
    $dirStmt = $pdo->prepare(
        <<<'SQL'
        SELECT directory_id, branch_code, full_name, job_title
          FROM branch_admin_directory
         WHERE LOWER(email) = LOWER(:email)
           AND is_active = TRUE
         ORDER BY branch_code ASC
        SQL
    );
    $dirStmt->execute(['email' => $normalizedEmail]);
    $activeEntries = $dirStmt->fetchAll(PDO::FETCH_ASSOC);

    $userStmt = $pdo->prepare(
        'SELECT user_id, role, employee_source FROM users WHERE LOWER(email) = LOWER(:email) FOR UPDATE'
    );
    $userStmt->execute(['email' => $normalizedEmail]);
    $existingUser = $userStmt->fetch(PDO::FETCH_ASSOC);

    $existingRole = $existingUser ? rbac_normalize_role_code($existingUser['role'] ?? null) : null;
    if ($existingUser && in_array($existingRole, DIRECTORY_PROTECTED_ROLES, true)) {
        $linkStmt = $pdo->prepare(
            'UPDATE branch_admin_directory SET user_id = CAST(:set_user_id AS uuid), updated_at = NOW() WHERE LOWER(email) = LOWER(:email) AND user_id IS DISTINCT FROM CAST(:check_user_id AS uuid)'
        );
        $linkStmt->execute([
            'set_user_id' => $existingUser['user_id'],
            'check_user_id' => $existingUser['user_id'],
            'email' => $normalizedEmail,
        ]);
        return ['synced' => false, 'reason' => 'protected_role', 'role' => $existingRole];
    }

    $flags = rbac_schema_flags($pdo);
    $hasScopes = !empty($flags['has_user_admin_scopes']);

    if ($activeEntries) {
        $allUnitRows = [];
        foreach ($activeEntries as $entry) {
            foreach (directory_resolve_branch_units($pdo, (string) $entry['branch_code'], $unitCache) as $u) {
                $allUnitRows[$u['unit_id']] = $u;
            }
        }
        $primaryUnit = $allUnitRows ? reset($allUnitRows) : null;
        $firstEntry = $activeEntries[0];

        if (!$existingUser) {
            $insertUser = $pdo->prepare(
                <<<'SQL'
                INSERT INTO users (
                    email, display_name, role, iam_profile, job_title,
                    unit_id, unit_code, unit_name, region_code, region_id,
                    is_terminated, created_at, updated_at
                ) VALUES (
                    :email, :display_name, 'ADMIN_BRANCH', '{}'::jsonb, :job_title,
                    :unit_id, :unit_code, :unit_name, :region_code, :region_id,
                    FALSE, NOW(), NOW()
                )
                RETURNING user_id
                SQL
            );
            $insertUser->execute([
                'email' => $normalizedEmail,
                'display_name' => $firstEntry['full_name'],
                'job_title' => $firstEntry['job_title'] ?? null,
                'unit_id' => $primaryUnit['unit_id'] ?? null,
                'unit_code' => $primaryUnit['unit_code'] ?? null,
                'unit_name' => $primaryUnit['unit_name'] ?? null,
                'region_code' => $primaryUnit['region_code'] ?? null,
                'region_id' => $primaryUnit['region_id'] ?? null,
            ]);
            $userId = (string) $insertUser->fetchColumn();
        } else {
            $userId = (string) $existingUser['user_id'];
            $updateUser = $pdo->prepare(
                "UPDATE users
                    SET role = 'ADMIN_BRANCH',
                        is_terminated = FALSE,
                        termination_date = NULL,
                        termination_reason = NULL,
                        updated_at = NOW()
                  WHERE user_id = CAST(:user_id AS uuid)"
            );
            $updateUser->execute(['user_id' => $userId]);
        }

        if ($userId !== '') {
            $linkStmt = $pdo->prepare(
                'UPDATE branch_admin_directory SET user_id = CAST(:user_id AS uuid), updated_at = NOW() WHERE LOWER(email) = LOWER(:email)'
            );
            $linkStmt->execute(['user_id' => $userId, 'email' => $normalizedEmail]);

            if ($hasScopes) {
                $delScopes = $pdo->prepare('DELETE FROM user_admin_scopes WHERE user_id = CAST(:user_id AS uuid)');
                $delScopes->execute(['user_id' => $userId]);
                if ($allUnitRows) {
                    $insScope = $pdo->prepare(
                        "INSERT INTO user_admin_scopes (user_id, scope_type, region_id, unit_id)
                         VALUES (CAST(:user_id AS uuid), 'UNIT', NULL, CAST(:unit_id AS uuid))"
                    );
                    foreach ($allUnitRows as $unit) {
                        $insScope->execute(['user_id' => $userId, 'unit_id' => $unit['unit_id']]);
                    }
                }
            }
        }
        return ['synced' => true, 'role' => 'ADMIN_BRANCH', 'unit_count' => count($allUnitRows)];
    }

    if ($existingUser && $existingRole === 'ADMIN_BRANCH') {
        $userId = (string) $existingUser['user_id'];
        if ($hasScopes) {
            $delScopes = $pdo->prepare('DELETE FROM user_admin_scopes WHERE user_id = CAST(:user_id AS uuid)');
            $delScopes->execute(['user_id' => $userId]);
        }
        $employeeSource = trim((string) ($existingUser['employee_source'] ?? ''));
        if ($employeeSource === KTV_ROSTER_IMPORT_SOURCE) {
            $demote = $pdo->prepare("UPDATE users SET role = 'KTV', updated_at = NOW() WHERE user_id = CAST(:user_id AS uuid)");
            $demote->execute(['user_id' => $userId]);
            return ['synced' => true, 'role' => 'KTV'];
        }
    }

    return ['synced' => true, 'role' => $existingRole];
}

function directory_validate_input(PDO $pdo, array $input, ?array $existing = null): array
{
    $branchCode = strtoupper(trim((string) ($input['branch_code'] ?? $input['branchCode'] ?? ($existing['branch_code'] ?? ''))));
    $fullName = trim((string) ($input['full_name'] ?? $input['fullName'] ?? ($existing['full_name'] ?? '')));
    $email = strtolower(trim((string) ($input['email'] ?? ($existing['email'] ?? ''))));
    $jobTitleRaw = array_key_exists('job_title', $input) || array_key_exists('jobTitle', $input)
        ? ($input['job_title'] ?? $input['jobTitle'])
        : ($existing['job_title'] ?? null);
    $jobTitle = $jobTitleRaw !== null && trim((string) $jobTitleRaw) !== ''
        ? mb_substr(trim((string) $jobTitleRaw), 0, 255, 'UTF-8')
        : null;
    $externalIdRaw = array_key_exists('external_id', $input) || array_key_exists('externalId', $input)
        ? ($input['external_id'] ?? $input['externalId'])
        : ($existing['external_id'] ?? null);
    $externalId = $externalIdRaw !== null && trim((string) $externalIdRaw) !== ''
        ? mb_substr(trim((string) $externalIdRaw), 0, 64, 'UTF-8')
        : null;
    $isActive = array_key_exists('is_active', $input) || array_key_exists('isActive', $input)
        ? directory_parse_boolean($input['is_active'] ?? $input['isActive'], true)
        : directory_parse_boolean($existing['is_active'] ?? true, true);

    if ($branchCode === '' || in_array($branchCode, DIRECTORY_EXCLUDED_BRANCH_CODES, true)) {
        throw new InvalidArgumentException('Mã chi nhánh không hợp lệ hoặc thuộc nhóm loại trừ (HO/TINPNC).');
    }
    if (!directory_resolve_branch_units($pdo, $branchCode)) {
        throw new InvalidArgumentException("Mã chi nhánh '{$branchCode}' chưa tồn tại trong danh mục org_units.");
    }
    if ($fullName === '' || mb_strlen($fullName, 'UTF-8') > 255) {
        throw new InvalidArgumentException('Họ tên nhân sự là bắt buộc và tối đa 255 ký tự.');
    }
    if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 255) {
        throw new InvalidArgumentException('Email nhân sự không hợp lệ.');
    }
    if (directory_is_test_title($jobTitle, $fullName)) {
        throw new InvalidArgumentException('Không thêm tài khoản test vào Danh bạ Admin Chi nhánh.');
    }

    return [
        'external_id' => $externalId,
        'branch_code' => $branchCode,
        'full_name' => $fullName,
        'job_title' => $jobTitle,
        'email' => $email,
        'is_active' => $isActive,
    ];
}

function directory_create(PDO $pdo, array $input, array $actor): array
{
    $data = directory_validate_input($pdo, $input);
    $mode = directory_storage_mode($pdo);
    $now = gmdate('c');

    if ($mode === 'local_preview') {
        $store = directory_local_read_all();
        $items = $store['items'];
        foreach ($items as $existing) {
            if (strtolower((string) ($existing['email'] ?? '')) === $data['email']
                && strtoupper((string) ($existing['branch_code'] ?? '')) === $data['branch_code']) {
                throw new RuntimeException('Email này đã tồn tại ở chi nhánh đã chọn.', 409);
            }
        }
        $record = [
            'directory_id' => directory_generate_uuid_v4(),
            'external_id' => $data['external_id'],
            'branch_code' => $data['branch_code'],
            'full_name' => $data['full_name'],
            'job_title' => $data['job_title'],
            'email' => $data['email'],
            'is_active' => $data['is_active'],
            'source' => 'manual',
            'user_id' => null,
            'created_at' => $now,
            'updated_at' => $now,
        ];
        $items[] = $record;
        directory_local_write_all($items);
        $branches = [];
        foreach (directory_list_valid_branches($pdo) as $b) {
            $branches[$b['branch_code']] = $b;
        }
        return directory_normalize_item_response($record, $branches);
    }

    $actorId = rbac_normalize_uuid($actor['user_id'] ?? null);
    $pdo->beginTransaction();
    try {
        $dup = $pdo->prepare(
            'SELECT directory_id FROM branch_admin_directory WHERE LOWER(email) = LOWER(:email) AND UPPER(branch_code) = UPPER(:branch_code)'
        );
        $dup->execute(['email' => $data['email'], 'branch_code' => $data['branch_code']]);
        if ($dup->fetch()) {
            $pdo->rollBack();
            throw new RuntimeException('Email này đã tồn tại ở chi nhánh đã chọn.', 409);
        }

        $stmt = $pdo->prepare(
            <<<'SQL'
            INSERT INTO branch_admin_directory (
                external_id, branch_code, full_name, job_title, email, is_active, source, created_by, updated_by
            ) VALUES (
                :external_id, :branch_code, :full_name, :job_title, :email, :is_active, 'manual',
                CAST(:created_by AS uuid), CAST(:updated_by AS uuid)
            )
            RETURNING *
            SQL
        );
        $stmt->execute([
            'external_id' => $data['external_id'],
            'branch_code' => $data['branch_code'],
            'full_name' => $data['full_name'],
            'job_title' => $data['job_title'],
            'email' => $data['email'],
            'is_active' => $data['is_active'] ? 'true' : 'false',
            'created_by' => $actorId,
            'updated_by' => $actorId,
        ]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        directory_sync_user_role_and_scopes($pdo, $data['email']);
        $pdo->commit();
        $branches = [];
        foreach (directory_list_valid_branches($pdo) as $b) {
            $branches[$b['branch_code']] = $b;
        }
        return directory_normalize_item_response($row ?: [], $branches);
    } catch (Throwable $exception) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $exception;
    }
}

function directory_update(PDO $pdo, string $directoryId, array $input, array $actor): array
{
    $id = rbac_normalize_uuid($directoryId);
    if ($id === null) {
        throw new InvalidArgumentException('ID danh bạ không hợp lệ.');
    }
    $mode = directory_storage_mode($pdo);
    $now = gmdate('c');

    if ($mode === 'local_preview') {
        $store = directory_local_read_all();
        $items = $store['items'];
        $foundIndex = null;
        foreach ($items as $idx => $item) {
            if (strtolower((string) ($item['directory_id'] ?? '')) === $id) {
                $foundIndex = $idx;
                break;
            }
        }
        if ($foundIndex === null) {
            throw new RuntimeException('Không tìm thấy nhân sự trong danh bạ.', 404);
        }
        $existing = $items[$foundIndex];
        $data = directory_validate_input($pdo, $input, $existing);
        foreach ($items as $idx => $other) {
            if ($idx !== $foundIndex
                && strtolower((string) ($other['email'] ?? '')) === $data['email']
                && strtoupper((string) ($other['branch_code'] ?? '')) === $data['branch_code']) {
                throw new RuntimeException('Email này đã tồn tại ở chi nhánh đã chọn.', 409);
            }
        }
        $updated = array_merge($existing, $data, ['updated_at' => $now]);
        $items[$foundIndex] = $updated;
        directory_local_write_all($items);
        $branches = [];
        foreach (directory_list_valid_branches($pdo) as $b) {
            $branches[$b['branch_code']] = $b;
        }
        return directory_normalize_item_response($updated, $branches);
    }

    $actorId = rbac_normalize_uuid($actor['user_id'] ?? null);
    $pdo->beginTransaction();
    try {
        $stmt = $pdo->prepare('SELECT * FROM branch_admin_directory WHERE directory_id = CAST(:id AS uuid) FOR UPDATE');
        $stmt->execute(['id' => $id]);
        $existing = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$existing) {
            $pdo->rollBack();
            throw new RuntimeException('Không tìm thấy nhân sự trong danh bạ.', 404);
        }
        $oldEmail = strtolower(trim((string) ($existing['email'] ?? '')));
        $data = directory_validate_input($pdo, $input, $existing);

        $dup = $pdo->prepare(
            'SELECT directory_id FROM branch_admin_directory WHERE LOWER(email) = LOWER(:email) AND UPPER(branch_code) = UPPER(:branch_code) AND directory_id <> CAST(:id AS uuid)'
        );
        $dup->execute(['email' => $data['email'], 'branch_code' => $data['branch_code'], 'id' => $id]);
        if ($dup->fetch()) {
            $pdo->rollBack();
            throw new RuntimeException('Email này đã tồn tại ở chi nhánh đã chọn.', 409);
        }

        $upd = $pdo->prepare(
            <<<'SQL'
            UPDATE branch_admin_directory
               SET external_id = :external_id,
                   branch_code = :branch_code,
                   full_name = :full_name,
                   job_title = :job_title,
                   email = :email,
                   is_active = :is_active,
                   updated_by = CAST(:updated_by AS uuid),
                   updated_at = NOW()
             WHERE directory_id = CAST(:id AS uuid)
            RETURNING *
            SQL
        );
        $upd->execute([
            'external_id' => $data['external_id'],
            'branch_code' => $data['branch_code'],
            'full_name' => $data['full_name'],
            'job_title' => $data['job_title'],
            'email' => $data['email'],
            'is_active' => $data['is_active'] ? 'true' : 'false',
            'updated_by' => $actorId,
            'id' => $id,
        ]);
        $updated = $upd->fetch(PDO::FETCH_ASSOC);
        directory_sync_user_role_and_scopes($pdo, $data['email']);
        if ($oldEmail !== '' && $oldEmail !== $data['email']) {
            directory_sync_user_role_and_scopes($pdo, $oldEmail);
        }
        $pdo->commit();
        $branches = [];
        foreach (directory_list_valid_branches($pdo) as $b) {
            $branches[$b['branch_code']] = $b;
        }
        return directory_normalize_item_response($updated ?: [], $branches);
    } catch (Throwable $exception) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $exception;
    }
}

function directory_delete(PDO $pdo, string $directoryId, array $actor): array
{
    $id = rbac_normalize_uuid($directoryId);
    if ($id === null) {
        throw new InvalidArgumentException('ID danh bạ không hợp lệ.');
    }
    unset($actor);
    $mode = directory_storage_mode($pdo);

    if ($mode === 'local_preview') {
        $store = directory_local_read_all();
        $items = $store['items'];
        $deleted = null;
        $remaining = [];
        foreach ($items as $item) {
            if (strtolower((string) ($item['directory_id'] ?? '')) === $id) {
                $deleted = $item;
            } else {
                $remaining[] = $item;
            }
        }
        if ($deleted === null) {
            throw new RuntimeException('Không tìm thấy nhân sự trong danh bạ.', 404);
        }
        directory_local_write_all($remaining);
        return ['deleted' => true, 'directory_id' => $id, 'storage_mode' => $mode];
    }

    $pdo->beginTransaction();
    try {
        $stmt = $pdo->prepare('SELECT directory_id, email FROM branch_admin_directory WHERE directory_id = CAST(:id AS uuid) FOR UPDATE');
        $stmt->execute(['id' => $id]);
        $existing = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$existing) {
            $pdo->rollBack();
            throw new RuntimeException('Không tìm thấy nhân sự trong danh bạ.', 404);
        }
        $del = $pdo->prepare('DELETE FROM branch_admin_directory WHERE directory_id = CAST(:id AS uuid)');
        $del->execute(['id' => $id]);
        directory_sync_user_role_and_scopes($pdo, (string) ($existing['email'] ?? ''));
        $pdo->commit();
        return ['deleted' => true, 'directory_id' => $id, 'storage_mode' => $mode];
    } catch (Throwable $exception) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $exception;
    }
}

function directory_import(PDO $pdo, array $parsed, array $actor, bool $dryRun = false): array
{
    $mode = directory_storage_mode($pdo);
    $rows = $parsed['rows'] ?? [];
    $errors = $parsed['errors'] ?? [];
    $skippedExcluded = $parsed['skipped_excluded'] ?? [];
    $deduplicated = $parsed['deduplicated'] ?? [];

    $existingEntries = directory_load_all_entries($pdo);
    $existingByKey = [];
    foreach ($existingEntries as $item) {
        $key = strtolower(trim((string) ($item['email'] ?? ''))) . '|' . strtoupper(trim((string) ($item['branch_code'] ?? '')));
        if ($key !== '|') {
            $existingByKey[$key] = $item;
        }
    }

    $inserted = 0;
    $updated = 0;
    $unchanged = 0;
    $inactiveCount = 0;
    $changes = [
        'inserted' => [],
        'updated' => [],
        'deactivated' => [],
    ];
    $emailsToSync = [];
    $now = gmdate('c');

    foreach ($rows as $row) {
        $key = strtolower($row['email']) . '|' . strtoupper($row['branch_code']);
        if (!$row['is_active']) {
            $inactiveCount++;
        }
        $existing = $existingByKey[$key] ?? null;
        if (!$existing) {
            $inserted++;
            if (count($changes['inserted']) < 150) {
                $changes['inserted'][] = $row;
            }
            $emailsToSync[$row['email']] = true;
            if (!$dryRun && $mode === 'local_preview') {
                $existingByKey[$key] = [
                    'directory_id' => directory_generate_uuid_v4(),
                    'external_id' => $row['external_id'],
                    'branch_code' => $row['branch_code'],
                    'full_name' => $row['full_name'],
                    'job_title' => $row['job_title'],
                    'email' => $row['email'],
                    'is_active' => $row['is_active'],
                    'source' => 'directory_import',
                    'user_id' => null,
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
            }
            continue;
        }

        $oldActive = directory_parse_boolean($existing['is_active'] ?? true, true);
        $changed = ((string) ($existing['full_name'] ?? '') !== (string) $row['full_name'])
            || ((string) ($existing['job_title'] ?? '') !== (string) ($row['job_title'] ?? ''))
            || ((string) ($existing['external_id'] ?? '') !== (string) ($row['external_id'] ?? ''))
            || ($oldActive !== (bool) $row['is_active']);
        if ($changed) {
            $updated++;
            $emailsToSync[$row['email']] = true;
            if (!$row['is_active'] && $oldActive && count($changes['deactivated']) < 100) {
                $changes['deactivated'][] = $row;
            } elseif (count($changes['updated']) < 150) {
                $changes['updated'][] = $row;
            }
            if (!$dryRun && $mode === 'local_preview') {
                $existingByKey[$key] = array_merge($existing, [
                    'external_id' => $row['external_id'],
                    'full_name' => $row['full_name'],
                    'job_title' => $row['job_title'],
                    'is_active' => $row['is_active'],
                    'source' => 'directory_import',
                    'updated_at' => $now,
                ]);
            }
        } else {
            $unchanged++;
        }
    }

    $canCommit = !$dryRun && count($errors) === 0 && count($rows) > 0;
    if ($canCommit) {
        if ($mode === 'local_preview') {
            directory_local_write_all(array_values($existingByKey));
        } else {
            $actorId = rbac_normalize_uuid($actor['user_id'] ?? null);
            $unitCache = directory_load_active_org_units($pdo);
            $pdo->beginTransaction();
            try {
                $upsert = $pdo->prepare(
                    <<<'SQL'
                    INSERT INTO branch_admin_directory (
                        external_id, branch_code, full_name, job_title, email, is_active, source, created_by, updated_by
                    ) VALUES (
                        :external_id, :branch_code, :full_name, :job_title, :email, :is_active, 'directory_import',
                        CAST(:created_by AS uuid), CAST(:updated_by AS uuid)
                    )
                    ON CONFLICT (LOWER(email), UPPER(branch_code)) DO UPDATE SET
                        external_id = EXCLUDED.external_id,
                        full_name = EXCLUDED.full_name,
                        job_title = EXCLUDED.job_title,
                        is_active = EXCLUDED.is_active,
                        source = 'directory_import',
                        updated_by = EXCLUDED.updated_by,
                        updated_at = NOW()
                    SQL
                );
                foreach ($rows as $row) {
                    $upsert->execute([
                        'external_id' => $row['external_id'],
                        'branch_code' => $row['branch_code'],
                        'full_name' => $row['full_name'],
                        'job_title' => $row['job_title'],
                        'email' => $row['email'],
                        'is_active' => $row['is_active'] ? 'true' : 'false',
                        'created_by' => $actorId,
                        'updated_by' => $actorId,
                    ]);
                }
                foreach (array_keys($emailsToSync) as $syncEmail) {
                    directory_sync_user_role_and_scopes($pdo, $syncEmail, $unitCache);
                }
                $pdo->commit();
            } catch (Throwable $exception) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                throw $exception;
            }
        }
    }

    return [
        'dry_run' => $dryRun,
        'dryRun' => $dryRun,
        'storage_mode' => $mode,
        'storageMode' => $mode,
        'total_rows' => (int) ($parsed['total_rows'] ?? count($rows)),
        'totalRows' => (int) ($parsed['total_rows'] ?? count($rows)),
        'valid_rows' => count($rows),
        'validRows' => count($rows),
        'inserted' => $inserted,
        'updated' => $updated,
        'unchanged' => $unchanged,
        'inactive_rows' => $inactiveCount,
        'inactiveRows' => $inactiveCount,
        'skipped_excluded' => count($skippedExcluded),
        'skippedExcluded' => count($skippedExcluded),
        'skipped_details' => array_slice($skippedExcluded, 0, 50),
        'deduplicated' => count($deduplicated),
        'deduplicated_details' => array_slice($deduplicated, 0, 50),
        'error_count' => count($errors),
        'errorCount' => count($errors),
        'errors' => $errors,
        'changes' => $changes,
        'can_import' => count($errors) === 0 && count($rows) > 0,
        'canImport' => count($errors) === 0 && count($rows) > 0,
    ];
}

function directory_upsert_from_roster_entries(PDO $pdo, array $entries, array $actor = []): void
{
    if (!$entries) {
        return;
    }
    $mode = directory_storage_mode($pdo);
    $now = gmdate('c');

    if ($mode === 'local_preview') {
        $store = directory_local_read_all();
        $byKey = [];
        foreach ($store['items'] as $item) {
            $k = strtolower(trim((string) ($item['email'] ?? ''))) . '|' . strtoupper(trim((string) ($item['branch_code'] ?? '')));
            if ($k !== '|') {
                $byKey[$k] = $item;
            }
        }
        foreach ($entries as $entry) {
            $email = strtolower(trim((string) ($entry['email'] ?? '')));
            $branchCode = strtoupper(trim((string) ($entry['branch_code'] ?? '')));
            if ($email === '' || $branchCode === '') {
                continue;
            }
            $k = $email . '|' . $branchCode;
            $active = (bool) ($entry['is_active'] ?? true);
            if (!isset($byKey[$k])) {
                if (!$active) {
                    continue;
                }
                $byKey[$k] = [
                    'directory_id' => directory_generate_uuid_v4(),
                    'external_id' => $entry['external_id'] ?? null,
                    'branch_code' => $branchCode,
                    'full_name' => (string) ($entry['full_name'] ?? ''),
                    'job_title' => $entry['job_title'] ?? null,
                    'email' => $email,
                    'is_active' => true,
                    'source' => 'roster_import',
                    'user_id' => null,
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
            } else {
                $byKey[$k] = array_merge($byKey[$k], [
                    'external_id' => $entry['external_id'] ?? ($byKey[$k]['external_id'] ?? null),
                    'full_name' => (string) ($entry['full_name'] ?: $byKey[$k]['full_name']),
                    'job_title' => $entry['job_title'] ?? ($byKey[$k]['job_title'] ?? null),
                    'is_active' => $active,
                    'source' => 'roster_import',
                    'updated_at' => $now,
                ]);
            }
        }
        directory_local_write_all(array_values($byKey));
        return;
    }

    $actorId = rbac_normalize_uuid($actor['user_id'] ?? null);
    $unitCache = directory_load_active_org_units($pdo);
    $activeByKey = [];
    $emailsToDeactivate = [];
    $syncedEmailSet = [];

    foreach ($entries as $entry) {
        $email = strtolower(trim((string) ($entry['email'] ?? '')));
        $branchCode = strtoupper(trim((string) ($entry['branch_code'] ?? '')));
        if ($email === '') {
            continue;
        }
        if (empty($entry['is_active'])) {
            $emailsToDeactivate[$email] = true;
            $syncedEmailSet[$email] = true;
            continue;
        }
        if ($branchCode === '' || in_array($branchCode, DIRECTORY_EXCLUDED_BRANCH_CODES, true)) {
            continue;
        }
        $key = $email . '|' . $branchCode;
        $activeByKey[$key] = [
            'external_id' => $entry['external_id'] ?? null,
            'branch_code' => $branchCode,
            'full_name' => (string) ($entry['full_name'] ?? ''),
            'job_title' => $entry['job_title'] ?? null,
            'email' => $email,
            'user_id' => rbac_normalize_uuid($entry['user_id'] ?? null),
            'created_by' => $actorId,
            'updated_by' => $actorId,
        ];
        $syncedEmailSet[$email] = true;
    }

    if ($emailsToDeactivate) {
        $deactivateStmt = $pdo->prepare(
            "UPDATE branch_admin_directory
                SET is_active = FALSE,
                    source = 'roster_import',
                    updated_by = CAST(:actor_id AS uuid),
                    updated_at = NOW()
              WHERE is_active = TRUE
                AND LOWER(email) IN (
                    SELECT LOWER(value)
                      FROM jsonb_array_elements_text(CAST(:emails AS jsonb)) AS item(value)
                )"
        );
        foreach (array_chunk(array_keys($emailsToDeactivate), 500) as $chunk) {
            $deactivateStmt->execute([
                'actor_id' => $actorId,
                'emails' => json_encode($chunk, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
            ]);
        }
    }

    if ($activeByKey) {
        $upsertStmt = $pdo->prepare(
            <<<'SQL'
            INSERT INTO branch_admin_directory (
                external_id, branch_code, full_name, job_title, email, is_active, source, user_id, created_by, updated_by
            )
            SELECT r.external_id,
                   r.branch_code,
                   r.full_name,
                   r.job_title,
                   r.email,
                   TRUE,
                   'roster_import',
                   r.user_id,
                   r.created_by,
                   r.updated_by
              FROM jsonb_to_recordset(CAST(:rows AS jsonb)) AS r(
                  external_id text,
                  branch_code text,
                  full_name text,
                  job_title text,
                  email text,
                  user_id uuid,
                  created_by uuid,
                  updated_by uuid
              )
            ON CONFLICT (LOWER(email), UPPER(branch_code)) DO UPDATE SET
                external_id = COALESCE(EXCLUDED.external_id, branch_admin_directory.external_id),
                full_name = EXCLUDED.full_name,
                job_title = COALESCE(EXCLUDED.job_title, branch_admin_directory.job_title),
                is_active = TRUE,
                source = 'roster_import',
                user_id = COALESCE(EXCLUDED.user_id, branch_admin_directory.user_id),
                updated_by = EXCLUDED.updated_by,
                updated_at = NOW()
            SQL
        );
        foreach (array_chunk(array_values($activeByKey), 250) as $chunk) {
            $upsertStmt->execute([
                'rows' => json_encode($chunk, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
            ]);
        }
    }

    $syncedEmails = array_keys($syncedEmailSet);
    if (!$syncedEmails) {
        return;
    }

    // Batch link directory entries to users.user_id.
    $linkStmt = $pdo->prepare(
        <<<'SQL'
        UPDATE branch_admin_directory AS d
           SET user_id = u.user_id,
               updated_at = NOW()
          FROM users AS u
         WHERE LOWER(u.email) = LOWER(d.email)
           AND d.user_id IS DISTINCT FROM u.user_id
           AND LOWER(d.email) IN (
               SELECT LOWER(value)
                 FROM jsonb_array_elements_text(CAST(:emails AS jsonb)) AS item(value)
           )
        SQL
    );
    foreach (array_chunk($syncedEmails, 500) as $chunk) {
        $linkStmt->execute([
            'emails' => json_encode($chunk, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
        ]);
    }

    $flags = rbac_schema_flags($pdo);
    $hasScopes = !empty($flags['has_user_admin_scopes']);
    if (!$hasScopes) {
        return;
    }

    // Batch resolve active branches per synced email and sync user_admin_scopes
    // strictly for ADMIN_BRANCH users (never touching protected privileged roles).
    $dirRowsByEmail = [];
    $dirStmt = $pdo->prepare(
        <<<'SQL'
        SELECT LOWER(email) AS email_key, branch_code
          FROM branch_admin_directory
         WHERE is_active = TRUE
           AND LOWER(email) IN (
               SELECT LOWER(value)
                 FROM jsonb_array_elements_text(CAST(:emails AS jsonb)) AS item(value)
           )
        SQL
    );
    $userStmt = $pdo->prepare(
        <<<'SQL'
        SELECT user_id, LOWER(email) AS email_key, role
          FROM users
         WHERE LOWER(email) IN (
             SELECT LOWER(value)
               FROM jsonb_array_elements_text(CAST(:emails AS jsonb)) AS item(value)
         )
        SQL
    );
    $branchUnitIdCache = [];
    $scopeRowsToInsert = [];
    $userIdsToReplaceScopes = [];

    foreach (array_chunk($syncedEmails, 500) as $chunk) {
        $encoded = json_encode($chunk, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        $dirStmt->execute(['emails' => $encoded]);
        foreach ($dirStmt->fetchAll(PDO::FETCH_ASSOC) as $dirRow) {
            $ek = (string) ($dirRow['email_key'] ?? '');
            $bc = strtoupper(trim((string) ($dirRow['branch_code'] ?? '')));
            if ($ek !== '' && $bc !== '') {
                $dirRowsByEmail[$ek][$bc] = true;
            }
        }
        $userStmt->execute(['emails' => $encoded]);
        foreach ($userStmt->fetchAll(PDO::FETCH_ASSOC) as $uRow) {
            $role = rbac_normalize_role_code($uRow['role'] ?? null);
            if ($role === null || in_array($role, DIRECTORY_PROTECTED_ROLES, true) || $role !== 'ADMIN_BRANCH') {
                continue;
            }
            $uid = (string) ($uRow['user_id'] ?? '');
            $ek = (string) ($uRow['email_key'] ?? '');
            if ($uid === '' || $ek === '' || empty($dirRowsByEmail[$ek])) {
                continue;
            }
            $userIdsToReplaceScopes[$uid] = $uid;
            $seenUnits = [];
            foreach (array_keys($dirRowsByEmail[$ek]) as $bc) {
                if (!array_key_exists($bc, $branchUnitIdCache)) {
                    $resolved = directory_resolve_branch_units($pdo, $bc, $unitCache);
                    $branchUnitIdCache[$bc] = array_values(array_unique(array_filter(array_map(
                        static fn(array $u): string => (string) ($u['unit_id'] ?? ''),
                        $resolved
                    ))));
                }
                foreach ($branchUnitIdCache[$bc] as $unitId) {
                    if (!isset($seenUnits[$unitId])) {
                        $seenUnits[$unitId] = true;
                        $scopeRowsToInsert[] = [
                            'user_id' => $uid,
                            'unit_id' => $unitId,
                        ];
                    }
                }
            }
        }
    }

    if ($userIdsToReplaceScopes) {
        $delScopesStmt = $pdo->prepare(
            "DELETE FROM user_admin_scopes
              WHERE user_id IN (
                  SELECT CAST(value AS uuid)
                    FROM jsonb_array_elements_text(CAST(:user_ids AS jsonb)) AS item(value)
              )"
        );
        foreach (array_chunk(array_values($userIdsToReplaceScopes), 500) as $chunk) {
            $delScopesStmt->execute([
                'user_ids' => json_encode($chunk, JSON_THROW_ON_ERROR),
            ]);
        }
    }

    if ($scopeRowsToInsert) {
        $insScopesStmt = $pdo->prepare(
            <<<'SQL'
            INSERT INTO user_admin_scopes (user_id, scope_type, region_id, unit_id)
            SELECT r.user_id, 'UNIT', NULL, r.unit_id
              FROM jsonb_to_recordset(CAST(:rows AS jsonb)) AS r(
                  user_id uuid,
                  unit_id uuid
              )
            SQL
        );
        foreach (array_chunk($scopeRowsToInsert, 1000) as $chunk) {
            $insScopesStmt->execute([
                'rows' => json_encode($chunk, JSON_THROW_ON_ERROR),
            ]);
        }
    }
}

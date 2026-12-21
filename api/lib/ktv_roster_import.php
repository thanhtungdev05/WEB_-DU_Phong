<?php
declare(strict_types=1);

require_once __DIR__ . '/rbac.php';
require_once __DIR__ . '/branch_admin_directory.php';

const KTV_ROSTER_IMPORT_SOURCE = 'ktv_roster_import';

const KTV_ROSTER_REQUIRED_HEADERS = [
    'Empl ID' => 'employee_id',
    'Name' => 'display_name',
    'Email' => 'email',
    'Job Title (VN)' => 'job_title',
    'Branch' => 'branch',
    'Parent Department' => 'parent_department',
    'Child Department 1' => 'child_department_1',
    'Child Department 2' => 'child_department_2',
    'Ghi chú xếp lớp' => 'class_code',
];

const KTV_ROSTER_SPREADSHEET_NAMESPACE = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const KTV_ROSTER_RELATIONSHIPS_NAMESPACE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const KTV_ROSTER_DASHBOARD_REGIONS = [
    'PNCDNB' => 'DNB',
    'PNCHCM' => 'HCM',
    'PNCTDDT' => 'TDDT - PNC',
    'PNCTNB' => 'TNB',
    'PNCTNMT' => 'TNMT - PNC',
    'TINDBB' => 'DBB',
    'TINHNI' => 'HNI',
    'TINTBB' => 'TBB',
    'TINTDDT' => 'TDDT - TIN',
    'TINTNMT' => 'TNMT - TIN',
    'SOC' => 'SOC',
    'TSOC' => 'TSOC',
    'PSOC' => 'PSOC',
];

// The workbook lists every SOC technician under Parent Department "SOC", while
// their units are catalogued under the SOC, TSOC or PSOC regions.
const KTV_ROSTER_REGION_FAMILIES = [
    'SOC' => ['SOC', 'TSOC', 'PSOC'],
    'TSOC' => ['SOC', 'TSOC', 'PSOC'],
    'PSOC' => ['SOC', 'TSOC', 'PSOC'],
];

const KTV_ROSTER_EXCLUDED_TITLE_KEYWORDS = [
    'ke toan',
    'thu ngan',
    'thu quy',
    'thu cuoc',
    'cong no',
    'tai chinh',
    'hanh chinh',
    'nhan su',
    'tuyen dung',
    'kinh doanh',
    'ban hang',
    'sales',
    'marketing',
    'truyen thong',
    'cham soc khach hang',
    'dich vu khach hang',
    'giao dich vien',
    'quay giao dich',
    'thu kho',
    'quan ly kho',
    'vat tu',
    'mua hang',
    'cung ung',
    'lai xe',
    'tai xe',
    'bao ve',
    'tap vu',
    'le tan',
    'van thu',
    'phap che',
    'kiem soat noi bo',
];

const KTV_ROSTER_KTV_TITLE_KEYWORDS = [
    'ky thuat',
    'tkbt',
    'bao tri',
    'trien khai',
    'lap dat',
    'ha tang',
    'mang luoi',
    'vien thong',
];

const KTV_ROSTER_SOC_TITLE_KEYWORDS = [
    'dieu hanh giam sat',
    'ho tro kh',
    'ho tro khach hang',
    'giam sat mang',
];

function ktv_roster_classify_job_title(
    ?string $jobTitle,
    ?string $displayName = null,
    ?string $regionCode = null,
    ?string $unitCode = null,
    ?string $branchCode = null
): array {
    if (directory_is_test_title($jobTitle, null)) {
        return [
            'keep' => false,
            'role' => null,
            'category' => 'test_account',
            'label' => 'Tài khoản test',
        ];
    }

    $norm = directory_normalize_vietnamese($jobTitle);
    if ($norm === '') {
        return [
            'keep' => true,
            'role' => 'KTV',
            'category' => null,
            'label' => null,
        ];
    }

    foreach (KTV_ROSTER_EXCLUDED_TITLE_KEYWORDS as $keyword) {
        if (str_contains($norm, $keyword)) {
            return [
                'keep' => false,
                'role' => null,
                'category' => 'excluded_job_title',
                'label' => 'Chức danh khối văn phòng / kinh doanh',
            ];
        }
    }

    if (directory_is_branch_admin_title($jobTitle, $displayName)) {
        $effectiveBranch = $branchCode ?? directory_extract_branch_code_from_unit($unitCode, $regionCode);
        if ($effectiveBranch === '' || in_array($effectiveBranch, DIRECTORY_EXCLUDED_BRANCH_CODES, true)) {
            return [
                'keep' => false,
                'role' => null,
                'category' => 'excluded_hq_admin',
                'label' => 'Quản lý cấp khối (HO/TINPNC)',
            ];
        }
        return [
            'keep' => true,
            'role' => 'ADMIN_BRANCH',
            'category' => null,
            'label' => null,
        ];
    }

    $isKtvTitle = preg_match('/\bktv\b/', $norm) === 1;
    if (!$isKtvTitle) {
        foreach (KTV_ROSTER_KTV_TITLE_KEYWORDS as $keyword) {
            if (str_contains($norm, $keyword)) {
                $isKtvTitle = true;
                break;
            }
        }
    }

    if (!$isKtvTitle) {
        $regionUpper = strtoupper(trim((string)$regionCode));
        $unitUpper = strtoupper(trim((string)$unitCode));
        $isSocContext = in_array($regionUpper, ['SOC', 'TSOC', 'PSOC'], true)
            || preg_match('/^(?:SOC|TSOC|PSOC)/', $unitUpper) === 1;
        if ($isSocContext) {
            if (preg_match('/\b(?:soc|noc)\b/', $norm) === 1) {
                $isKtvTitle = true;
            } else {
                foreach (KTV_ROSTER_SOC_TITLE_KEYWORDS as $keyword) {
                    if (str_contains($norm, $keyword)) {
                        $isKtvTitle = true;
                        break;
                    }
                }
            }
        }
    }

    if ($isKtvTitle) {
        return [
            'keep' => true,
            'role' => 'KTV',
            'category' => null,
            'label' => null,
        ];
    }

    return [
        'keep' => false,
        'role' => null,
        'category' => 'unmatched_job_title',
        'label' => 'Chức danh khác (ngoài nhóm KTV & Admin CN)',
    ];
}

function ktv_roster_header_field(string $header): ?string
{
    $trimmed = trim($header);
    if ($trimmed === '') {
        return null;
    }
    if (isset(KTV_ROSTER_REQUIRED_HEADERS[$trimmed])) {
        return KTV_ROSTER_REQUIRED_HEADERS[$trimmed];
    }
    return match (directory_normalize_vietnamese($trimmed)) {
        'empl id', 'employee id', 'emp id', 'ma nv', 'ma nhan vien' => 'employee_id',
        'name', 'full name', 'employee name', 'ho ten', 'ho va ten' => 'display_name',
        'email', 'mail', 'work email', 'email fpt' => 'email',
        'job title vn', 'job title', 'chuc danh', 'chuc vu', 'vi tri', 'vi tri cong viec' => 'job_title',
        'branch' => 'branch',
        'parent department', 'parent dept', 'vung', 'khoi' => 'parent_department',
        'child department 1', 'child dept 1', 'don vi 1', 'phong ban 1' => 'child_department_1',
        'child department 2', 'child dept 2', 'don vi 2', 'phong ban 2' => 'child_department_2',
        'ghi chu xep lop', 'ma lop' => 'class_code',
        default => null,
    };
}

function ktv_roster_column_index(string $reference): int
{
    if (!preg_match('/^([A-Z]+)/i', $reference, $matches)) {
        throw new RuntimeException('Invalid XLSX cell reference: ' . $reference);
    }
    $index = 0;
    foreach (str_split(strtoupper($matches[1])) as $character) {
        $index = ($index * 26) + (ord($character) - 64);
    }
    return $index - 1;
}

function ktv_roster_xml_document(string $contents, string $description): DOMDocument
{
    $previousInternalErrors = libxml_use_internal_errors(true);
    libxml_clear_errors();
    try {
        $document = new DOMDocument();
        if (!$document->loadXML($contents, LIBXML_NONET | LIBXML_COMPACT)) {
            throw new RuntimeException("Unable to parse $description.");
        }
        return $document;
    } finally {
        libxml_clear_errors();
        libxml_use_internal_errors($previousInternalErrors);
    }
}

function ktv_roster_relationships(ZipArchive $zip, string $path): array
{
    $contents = $zip->getFromName($path);
    if ($contents === false) {
        throw new RuntimeException("XLSX relationship file is missing: $path");
    }
    $document = ktv_roster_xml_document($contents, "XLSX relationship file: $path");
    $xpath = new DOMXPath($document);
    $relationships = $xpath->query(
        '/*[local-name()="Relationships"]/*[local-name()="Relationship"]'
    );
    if ($relationships === false) {
        throw new RuntimeException("Unable to read XLSX relationship file: $path");
    }
    $map = [];
    foreach ($relationships as $relationship) {
        if (!$relationship instanceof DOMElement) {
            continue;
        }
        $relationshipId = trim($relationship->getAttribute('Id'));
        $target = trim($relationship->getAttribute('Target'));
        if ($relationshipId !== '' && $target !== '') {
            $map[$relationshipId] = $target;
        }
    }
    return $map;
}

function ktv_roster_shared_strings(ZipArchive $zip): array
{
    $contents = $zip->getFromName('xl/sharedStrings.xml');
    if ($contents === false) {
        return [];
    }
    $reader = new XMLReader();
    if (!$reader->XML($contents, null, LIBXML_NONET | LIBXML_COMPACT)) {
        throw new RuntimeException('Unable to parse XLSX shared strings.');
    }
    $strings = [];
    while ($reader->read()) {
        if ($reader->nodeType !== XMLReader::ELEMENT || $reader->localName !== 'si') {
            continue;
        }
        $node = $reader->expand();
        if (!$node) {
            continue;
        }
        $text = '';
        foreach ($node->getElementsByTagName('t') as $part) {
            $text .= $part->textContent;
        }
        $strings[] = $text;
    }
    $reader->close();
    return $strings;
}

function ktv_roster_sheet_target_path(string $target): string
{
    $target = str_replace('\\', '/', trim($target));
    if (str_starts_with($target, '/')) {
        return ltrim($target, '/');
    }
    while (str_starts_with($target, '../')) {
        $target = substr($target, 3);
    }
    return str_starts_with($target, 'xl/') ? $target : 'xl/' . $target;
}

function ktv_roster_workbook_sheets(ZipArchive $zip): array
{
    $workbookXml = $zip->getFromName('xl/workbook.xml');
    if ($workbookXml === false) {
        throw new RuntimeException('The XLSX workbook descriptor is missing.');
    }
    $document = ktv_roster_xml_document($workbookXml, 'the XLSX workbook descriptor');
    $xpath = new DOMXPath($document);
    $sheetNodes = $xpath->query(
        '/*[local-name()="workbook"]/*[local-name()="sheets"]/*[local-name()="sheet"]'
    );
    if ($sheetNodes === false || $sheetNodes->length < 1) {
        throw new RuntimeException('The XLSX workbook does not contain a worksheet.');
    }
    $relationships = ktv_roster_relationships($zip, 'xl/_rels/workbook.xml.rels');

    $sheets = [];
    foreach ($sheetNodes as $sheetNode) {
        if (!$sheetNode instanceof DOMElement) {
            continue;
        }
        $relationshipId = trim($sheetNode->getAttributeNS(KTV_ROSTER_RELATIONSHIPS_NAMESPACE, 'id'));
        if ($relationshipId === '') {
            foreach ($sheetNode->attributes as $attribute) {
                if ($attribute->localName === 'id' && $attribute->namespaceURI !== null) {
                    $relationshipId = trim($attribute->value);
                    break;
                }
            }
        }
        $target = $relationships[$relationshipId] ?? null;
        if (!is_string($target) || trim($target) === '') {
            throw new RuntimeException('Unable to resolve XLSX worksheet: ' . $sheetNode->getAttribute('name'));
        }
        $sheets[] = [
            'name' => trim($sheetNode->getAttribute('name')),
            'path' => ktv_roster_sheet_target_path($target),
            'relationship_id' => $relationshipId,
        ];
    }
    if (!$sheets) {
        throw new RuntimeException('The XLSX workbook does not contain a resolvable worksheet.');
    }
    return $sheets;
}

function ktv_roster_first_sheet_path(ZipArchive $zip): string
{
    $sheets = ktv_roster_workbook_sheets($zip);
    return (string)$sheets[0]['path'];
}

function ktv_roster_uses_1904_dates(ZipArchive $zip): bool
{
    $contents = $zip->getFromName('xl/workbook.xml');
    if ($contents === false) {
        throw new RuntimeException('The XLSX workbook descriptor is missing.');
    }
    $document = ktv_roster_xml_document($contents, 'the XLSX workbook descriptor');
    $xpath = new DOMXPath($document);
    $properties = $xpath->query(
        '/*[local-name()="workbook"]/*[local-name()="workbookPr"][1]'
    );
    if ($properties === false || $properties->length === 0) {
        return false;
    }
    $node = $properties->item(0);
    $value = $node instanceof DOMElement
        ? strtolower(trim($node->getAttribute('date1904')))
        : '0';
    return in_array($value, ['1', 'true'], true);
}

function ktv_roster_cell_value(DOMElement $cell, array $sharedStrings): string
{
    $type = $cell->getAttribute('t');
    if ($type === 'inlineStr') {
        $value = '';
        foreach ($cell->getElementsByTagName('t') as $part) {
            $value .= $part->textContent;
        }
        return $value;
    }
    $valueNodes = $cell->getElementsByTagName('v');
    $raw = $valueNodes->length ? $valueNodes->item(0)->textContent : '';
    if ($type === 's') {
        return $sharedStrings[(int)$raw] ?? '';
    }
    if ($type === 'b') {
        return $raw === '1' ? 'TRUE' : 'FALSE';
    }
    return $raw;
}

function ktv_roster_nullable_text(mixed $value, int $maximumLength = 500): ?string
{
    $text = trim((string)$value);
    if ($text === '') {
        return null;
    }
    $length = function_exists('mb_strlen') ? mb_strlen($text) : strlen($text);
    if ($length > $maximumLength) {
        throw new RuntimeException('Text value exceeds the maximum length.');
    }
    return $text;
}

function ktv_roster_excel_date(mixed $value, bool $uses1904Dates = false): ?string
{
    if ($value === null || $value === '') {
        return null;
    }
    if (is_numeric($value)) {
        $serial = (float)$value;
        if ($serial <= 0) {
            return null;
        }
        $days = (int)floor($serial);
        $epoch = $uses1904Dates ? '1904-01-01' : '1899-12-30';
        return (new DateTimeImmutable($epoch, new DateTimeZone('UTC')))
            ->modify("+$days days")
            ->format('Y-m-d');
    }

    $text = trim((string)$value);
    if ($text === '') {
        return null;
    }
    $formats = [
        ['!Y-m-d', 'Y-m-d'],
        ['!d/m/Y', 'd/m/Y'],
        ['!d-m-Y', 'd-m-Y'],
        ['!d/m/y', 'd/m/y'],
        ['!d-m-y', 'd-m-y'],
        ['!Y-m-d H:i:s', 'Y-m-d H:i:s'],
        ['!d/m/Y H:i:s', 'd/m/Y H:i:s'],
    ];
    foreach ($formats as [$format, $comparisonFormat]) {
        $date = DateTimeImmutable::createFromFormat($format, $text, new DateTimeZone('UTC'));
        $errors = DateTimeImmutable::getLastErrors();
        $valid = $errors === false || ($errors['warning_count'] === 0 && $errors['error_count'] === 0);
        if ($date && $valid && $date->format($comparisonFormat) === $text) {
            return $date->format('Y-m-d');
        }
    }

    throw new RuntimeException('Invalid date value: ' . $text);
}

function ktv_roster_normalize_row(array $row, int $rowNumber, bool $uses1904Dates = false): array
{
    $employeeId = trim((string)($row['employee_id'] ?? ''));
    $email = strtolower(trim((string)($row['email'] ?? '')));
    $displayName = trim((string)($row['display_name'] ?? ''));
    $sourceRegion = strtoupper(trim((string)($row['parent_department'] ?? '')));

    if (!preg_match('/^\d{4,8}$/', $employeeId)) {
        throw new RuntimeException("Row $rowNumber has invalid Empl ID; expected 4 to 8 digits.");
    }
    $employeeId = str_pad($employeeId, 8, '0', STR_PAD_LEFT);
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        throw new RuntimeException("Row $rowNumber has invalid Email.");
    }
    if ($displayName === '') {
        throw new RuntimeException("Row $rowNumber has empty Name.");
    }
    if (!isset(KTV_ROSTER_DASHBOARD_REGIONS[$sourceRegion])) {
        throw new RuntimeException("Row $rowNumber has unsupported Parent Department: $sourceRegion.");
    }

    $childDepartment2 = ktv_roster_nullable_text($row['child_department_2'] ?? null, 100);
    $childDepartment1 = ktv_roster_nullable_text($row['child_department_1'] ?? null, 100);
    $preferredUnit = ktv_roster_nullable_text($row['unit_code'] ?? null, 100);
    $unitCode = $preferredUnit ?: ($childDepartment2 ?: $childDepartment1);

    return [
        'employee_id' => $employeeId,
        'display_name' => $displayName,
        'email' => $email,
        'job_title' => ktv_roster_nullable_text($row['job_title'] ?? null),
        'branch' => ktv_roster_nullable_text($row['branch'] ?? null, 100),
        'parent_department' => $sourceRegion,
        'child_department_1' => $childDepartment1,
        'child_department_2' => $childDepartment2,
        'class_code' => ktv_roster_nullable_text($row['class_code'] ?? null, 50),
        'unit_code' => $unitCode,
        'unit_name' => $unitCode,
        'region_code' => $sourceRegion,
        'dashboard_region' => KTV_ROSTER_DASHBOARD_REGIONS[$sourceRegion],
        'source_row' => $rowNumber,
    ];
}

function ktv_roster_sheet_name_key(string $name): string
{
    $name = preg_replace('/\s+/u', ' ', trim($name)) ?? trim($name);
    return function_exists('mb_strtolower')
        ? mb_strtolower($name, 'UTF-8')
        : strtolower($name);
}

function ktv_roster_sheet_matches_hr_headers(
    ZipArchive $zip,
    array $sheet,
    array $sharedStrings
): bool {
    $sheetPath = (string)($sheet['path'] ?? '');
    $sheetXml = $zip->getFromName($sheetPath);
    if ($sheetXml === false) {
        return false;
    }
    $reader = new XMLReader();
    if (!$reader->XML($sheetXml, null, LIBXML_NONET | LIBXML_COMPACT)) {
        return false;
    }
    $foundFields = [];
    try {
        while ($reader->read()) {
            if ($reader->nodeType !== XMLReader::ELEMENT || $reader->localName !== 'row') {
                continue;
            }
            $rowNumber = (int)($reader->getAttribute('r') ?: 0);
            if ($rowNumber !== 1) {
                break;
            }
            $node = $reader->expand();
            if ($node) {
                foreach ($node->getElementsByTagName('c') as $cell) {
                    if (!$cell instanceof DOMElement) {
                        continue;
                    }
                    $field = ktv_roster_header_field(ktv_roster_cell_value($cell, $sharedStrings));
                    if ($field !== null) {
                        $foundFields[$field] = true;
                    }
                }
            }
            break;
        }
    } finally {
        $reader->close();
    }
    return isset($foundFields['employee_id'], $foundFields['email'], $foundFields['parent_department']);
}

function ktv_roster_sort_count_groups(array $groups): array
{
    $list = array_values($groups);
    usort($list, static function (array $a, array $b): int {
        $cmp = ((int)($b['count'] ?? 0)) <=> ((int)($a['count'] ?? 0));
        if ($cmp !== 0) {
            return $cmp;
        }
        return strcmp(
            (string)($a['key'] ?? $a['title'] ?? $a['label'] ?? ''),
            (string)($b['key'] ?? $b['title'] ?? $b['label'] ?? '')
        );
    });
    return $list;
}

function ktv_roster_parse_worksheet(
    ZipArchive $zip,
    array $sheet,
    array $sharedStrings,
    bool $uses1904Dates,
    array $requiredHeaders,
    callable $normalizer,
    ?array $unitCache = null
): array {
    $sheetName = trim((string)($sheet['name'] ?? ''));
    $sheetPath = (string)($sheet['path'] ?? '');
    $sheetXml = $zip->getFromName($sheetPath);
    if ($sheetXml === false) {
        throw new RuntimeException('The XLSX worksheet is missing: ' . $sheetPath);
    }

    $reader = new XMLReader();
    if (!$reader->XML($sheetXml, null, LIBXML_NONET | LIBXML_COMPACT)) {
        throw new RuntimeException('Unable to parse XLSX worksheet: ' . $sheetName);
    }

    $allowedFields = array_flip(array_values($requiredHeaders));
    $headerFieldsByIndex = [];
    $headers = [];
    $rows = [];
    $errors = [];
    $seenEmployeeIds = [];
    $seenEmails = [];
    $scannedRows = 0;
    $skippedRows = 0;
    $ktvRows = 0;
    $branchAdminRows = 0;
    $hasClassCodeColumn = false;
    $acceptedKtvTitles = [];
    $acceptedAdminTitles = [];
    $skippedCategories = [];
    $skippedGroups = [];

    $recordSkip = static function (string $category, string $label, string $groupKey) use (
        &$skippedRows,
        &$skippedCategories,
        &$skippedGroups
    ): void {
        $skippedRows++;
        if (!isset($skippedCategories[$category])) {
            $skippedCategories[$category] = [
                'category' => $category,
                'label' => $label,
                'count' => 0,
            ];
        }
        $skippedCategories[$category]['count']++;

        $compositeKey = $category . '|' . $groupKey;
        if (!isset($skippedGroups[$compositeKey])) {
            $skippedGroups[$compositeKey] = [
                'category' => $category,
                'label' => $label,
                'key' => $groupKey,
                'count' => 0,
            ];
        }
        $skippedGroups[$compositeKey]['count']++;
    };

    try {
        while ($reader->read()) {
            if ($reader->nodeType !== XMLReader::ELEMENT || $reader->localName !== 'row') {
                continue;
            }
            $rowNumber = (int)($reader->getAttribute('r') ?: 0);
            $node = $reader->expand();
            if (!$node) {
                continue;
            }
            $values = [];
            foreach ($node->getElementsByTagName('c') as $cell) {
                if (!$cell instanceof DOMElement) {
                    continue;
                }
                $index = ktv_roster_column_index($cell->getAttribute('r'));
                if ($rowNumber !== 1 && !isset($headerFieldsByIndex[$index])) {
                    continue;
                }
                $values[$index] = ktv_roster_cell_value($cell, $sharedStrings);
            }

            if ($rowNumber === 1) {
                foreach ($values as $index => $value) {
                    $header = trim((string)$value);
                    $headers[$index] = $header;
                    if (isset($requiredHeaders[$header])) {
                        $headerFieldsByIndex[$index] = $requiredHeaders[$header];
                        continue;
                    }
                    $mapped = ktv_roster_header_field($header);
                    if ($mapped !== null && isset($allowedFields[$mapped]) && !in_array($mapped, $headerFieldsByIndex, true)) {
                        $headerFieldsByIndex[$index] = $mapped;
                    }
                }

                $missing = [];
                $coreLabels = [
                    'employee_id' => 'Empl ID',
                    'display_name' => 'Name',
                    'email' => 'Email',
                    'job_title' => 'Job Title (VN)',
                    'parent_department' => 'Parent Department',
                ];
                foreach ($coreLabels as $field => $defaultLabel) {
                    if (isset($allowedFields[$field]) && !in_array($field, $headerFieldsByIndex, true)) {
                        $expectedHeader = array_search($field, $requiredHeaders, true);
                        $missing[] = is_string($expectedHeader) ? $expectedHeader : $defaultLabel;
                    }
                }
                $needsChildDept = isset($allowedFields['child_department_1']) || isset($allowedFields['child_department_2']);
                if (
                    $needsChildDept
                    && !in_array('child_department_1', $headerFieldsByIndex, true)
                    && !in_array('child_department_2', $headerFieldsByIndex, true)
                ) {
                    $missing[] = 'Child Department 1 / Child Department 2';
                }
                if ($missing) {
                    $errors[] = [
                        'sheet' => $sheetName,
                        'row' => 1,
                        'message' => 'Missing required headers: ' . implode(', ', $missing),
                    ];
                    break;
                }
                $hasClassCodeColumn = in_array('class_code', $headerFieldsByIndex, true);
                continue;
            }

            if (!$headerFieldsByIndex) {
                continue;
            }
            $hasMappedValue = false;
            foreach (array_keys($headerFieldsByIndex) as $index) {
                if (trim((string)($values[$index] ?? '')) !== '') {
                    $hasMappedValue = true;
                    break;
                }
            }
            if (!$hasMappedValue) {
                continue;
            }
            $scannedRows++;

            $raw = [];
            foreach ($headerFieldsByIndex as $index => $field) {
                $raw[$field] = $values[$index] ?? '';
            }

            $rawJobTitle = trim((string)($raw['job_title'] ?? ''));
            $rawName = trim((string)($raw['display_name'] ?? ''));
            $sourceRegion = strtoupper(trim((string)($raw['parent_department'] ?? '')));

            if (directory_is_test_title($rawJobTitle, null)) {
                $recordSkip('test_account', 'Tài khoản test', $rawJobTitle !== '' ? $rawJobTitle : 'Nhân sự test');
                continue;
            }

            try {
                $childDept2Raw = ktv_roster_nullable_text($raw['child_department_2'] ?? null, 100);
                $childDept1Raw = ktv_roster_nullable_text($raw['child_department_1'] ?? null, 100);
            } catch (Throwable $exception) {
                $errors[] = [
                    'sheet' => $sheetName,
                    'row' => $rowNumber,
                    'message' => $exception->getMessage(),
                ];
                continue;
            }

            $c2Upper = strtoupper((string)$childDept2Raw);
            $c1Upper = strtoupper((string)$childDept1Raw);
            if ($unitCache !== null) {
                if ($c2Upper !== '' && isset($unitCache[$c2Upper])) {
                    $resolvedUnitCode = $c2Upper;
                } elseif ($c1Upper !== '' && isset($unitCache[$c1Upper])) {
                    $resolvedUnitCode = $c1Upper;
                } else {
                    $resolvedUnitCode = $c2Upper !== '' ? $c2Upper : $c1Upper;
                }
            } else {
                $resolvedUnitCode = $c2Upper !== '' ? $c2Upper : $c1Upper;
            }

            if (!isset(KTV_ROSTER_DASHBOARD_REGIONS[$sourceRegion])) {
                if (
                    $unitCache !== null
                    && in_array($sourceRegion, ['', 'TIN', 'PNC', 'TINPNC'], true)
                    && $resolvedUnitCode !== ''
                    && isset($unitCache[$resolvedUnitCode])
                ) {
                    $sourceRegion = strtoupper((string)($unitCache[$resolvedUnitCode]['region_code'] ?? ''));
                }
                if (!isset(KTV_ROSTER_DASHBOARD_REGIONS[$sourceRegion])) {
                    $recordSkip(
                        'outside_region',
                        'Ngoài khối kỹ thuật (TIN/PNC/SOC)',
                        $sourceRegion !== '' ? $sourceRegion : '(Trống)'
                    );
                    continue;
                }
            }

            if ($unitCache !== null) {
                if ($resolvedUnitCode === '' || !isset($unitCache[$resolvedUnitCode])) {
                    $recordSkip(
                        'outside_org_unit',
                        'Đơn vị ngoài danh mục đào tạo (org_units)',
                        $sourceRegion . ' / ' . ($resolvedUnitCode !== '' ? $resolvedUnitCode : '(Trống)')
                    );
                    continue;
                }
            }

            $branchCode = directory_extract_branch_code_from_unit($resolvedUnitCode, $sourceRegion);
            $classification = ktv_roster_classify_job_title(
                $rawJobTitle,
                $rawName,
                $sourceRegion,
                $resolvedUnitCode,
                $branchCode
            );
            if (empty($classification['keep'])) {
                $recordSkip(
                    (string)($classification['category'] ?? 'unmatched_job_title'),
                    (string)($classification['label'] ?? 'Chức danh khác (ngoài nhóm KTV & Admin CN)'),
                    $rawJobTitle !== '' ? $rawJobTitle : '(Trống)'
                );
                continue;
            }

            $raw['parent_department'] = $sourceRegion;
            if ($resolvedUnitCode !== '') {
                $raw['unit_code'] = $resolvedUnitCode;
            }

            try {
                $normalized = $normalizer($raw, $rowNumber, $uses1904Dates);
                $normalized['source_sheet'] = $sheetName;
                $normalized['_has_class_code'] = $hasClassCodeColumn;
                $normalized['classified_role'] = $classification['role'];
                $employeeId = (string)($normalized['employee_id'] ?? '');
                $email = strtolower(trim((string)($normalized['email'] ?? '')));
                if ($employeeId !== '' && isset($seenEmployeeIds[$employeeId])) {
                    throw new RuntimeException("Row $rowNumber duplicates Empl ID $employeeId.");
                }
                if ($email !== '' && isset($seenEmails[$email])) {
                    throw new RuntimeException("Row $rowNumber duplicates Email $email.");
                }
                if ($employeeId !== '') {
                    $seenEmployeeIds[$employeeId] = true;
                }
                if ($email !== '') {
                    $seenEmails[$email] = true;
                }
                $rows[] = $normalized;

                $titleDisplay = $rawJobTitle !== '' ? $rawJobTitle : '(Chưa ghi chức danh)';
                if ($classification['role'] === 'ADMIN_BRANCH') {
                    $branchAdminRows++;
                    if (!isset($acceptedAdminTitles[$titleDisplay])) {
                        $acceptedAdminTitles[$titleDisplay] = ['title' => $titleDisplay, 'count' => 0];
                    }
                    $acceptedAdminTitles[$titleDisplay]['count']++;
                } else {
                    $ktvRows++;
                    if (!isset($acceptedKtvTitles[$titleDisplay])) {
                        $acceptedKtvTitles[$titleDisplay] = ['title' => $titleDisplay, 'count' => 0];
                    }
                    $acceptedKtvTitles[$titleDisplay]['count']++;
                }
            } catch (Throwable $exception) {
                $errors[] = [
                    'sheet' => $sheetName,
                    'row' => $rowNumber,
                    'message' => $exception->getMessage(),
                ];
            }
        }
    } finally {
        $reader->close();
    }

    $keptRows = count($rows);
    return [
        'name' => $sheetName,
        'headers' => array_values($headers),
        'rows' => $rows,
        'errors' => $errors,
        'totalRows' => $keptRows,
        'scannedRows' => $scannedRows,
        'skippedRows' => $skippedRows,
        'ktvRows' => $ktvRows,
        'branchAdminRows' => $branchAdminRows,
        'hasClassCodeColumn' => $hasClassCodeColumn,
        'filterSummary' => [
            'scanned_rows' => $scannedRows,
            'kept_rows' => $keptRows,
            'skipped_rows' => $skippedRows,
            'ktv_rows' => $ktvRows,
            'branch_admin_rows' => $branchAdminRows,
            'has_class_code_column' => $hasClassCodeColumn,
            'accepted_ktv_titles' => ktv_roster_sort_count_groups($acceptedKtvTitles),
            'accepted_admin_titles' => ktv_roster_sort_count_groups($acceptedAdminTitles),
            'skipped_categories' => ktv_roster_sort_count_groups($skippedCategories),
            'skipped_groups' => array_slice(ktv_roster_sort_count_groups($skippedGroups), 0, 40),
        ],
    ];
}

function parse_ktv_roster_xlsx(string $path, ?array $unitCache = null): array
{
    if (!is_file($path)) {
        throw new RuntimeException('KTV roster workbook not found: ' . $path);
    }
    if (!class_exists(ZipArchive::class)) {
        throw new RuntimeException('PHP ZipArchive extension is required to read XLSX files.');
    }

    $zip = new ZipArchive();
    if ($zip->open($path) !== true) {
        throw new RuntimeException('Unable to open KTV roster workbook: ' . $path);
    }

    try {
        $sharedStrings = ktv_roster_shared_strings($zip);
        $uses1904Dates = ktv_roster_uses_1904_dates($zip);
        $sheets = ktv_roster_workbook_sheets($zip);
        $activeSheet = null;
        $legacyActiveSheet = null;
        foreach ($sheets as $sheet) {
            $sheetName = ktv_roster_sheet_name_key((string)($sheet['name'] ?? ''));
            if ($sheetName === 'nghỉ việc') {
                throw new RuntimeException(
                    'Sheet "Nghỉ việc" is no longer supported. Use one complete KTV roster sheet; '
                    . 'employees missing from that sheet will be marked as terminated.'
                );
            }
            if ($sheetName === 'danh sách ktv' && $activeSheet === null) {
                $activeSheet = $sheet;
            }
            if ($sheetName === 'tân binh' && $legacyActiveSheet === null) {
                $legacyActiveSheet = $sheet;
            }
        }
        if ($activeSheet === null && $legacyActiveSheet === null) {
            foreach ($sheets as $sheet) {
                if (ktv_roster_sheet_matches_hr_headers($zip, $sheet, $sharedStrings)) {
                    $activeSheet = $sheet;
                    break;
                }
            }
        }
        $activeSheet ??= $legacyActiveSheet ?? $sheets[0];

        $active = ktv_roster_parse_worksheet(
            $zip,
            $activeSheet,
            $sharedStrings,
            $uses1904Dates,
            KTV_ROSTER_REQUIRED_HEADERS,
            'ktv_roster_normalize_row',
            $unitCache
        );
        $totalRows = (int)$active['totalRows'];
        $scannedRows = (int)($active['scannedRows'] ?? $totalRows);
        $skippedRows = (int)($active['skippedRows'] ?? 0);
        $ktvRows = (int)($active['ktvRows'] ?? 0);
        $branchAdminRows = (int)($active['branchAdminRows'] ?? 0);
        $hasClassCodeColumn = (bool)($active['hasClassCodeColumn'] ?? true);
        $filterSummary = $active['filterSummary'] ?? [];

        return [
            'headers' => $active['headers'],
            'rows' => $active['rows'],
            'termination_headers' => [],
            'termination_rows' => [],
            'errors' => $active['errors'],
            'totalRows' => $totalRows,
            'total_rows' => $totalRows,
            'scannedRows' => $scannedRows,
            'scanned_rows' => $scannedRows,
            'skippedRows' => $skippedRows,
            'skipped_rows' => $skippedRows,
            'ktvRows' => $ktvRows,
            'ktv_rows' => $ktvRows,
            'branchAdminRows' => $branchAdminRows,
            'branch_admin_rows' => $branchAdminRows,
            'hasClassCodeColumn' => $hasClassCodeColumn,
            'has_class_code_column' => $hasClassCodeColumn,
            'filterSummary' => $filterSummary,
            'filter_summary' => $filterSummary,
            'activeRows' => count($active['rows']),
            'active_rows' => count($active['rows']),
            'terminationRows' => 0,
            'termination_row_count' => 0,
            'importMode' => 'snapshot',
            'import_mode' => 'snapshot',
            'sheetNames' => array_values(array_map(
                static fn(array $sheet): string => (string)($sheet['name'] ?? ''),
                $sheets
            )),
            'sheet_names' => array_values(array_map(
                static fn(array $sheet): string => (string)($sheet['name'] ?? ''),
                $sheets
            )),
        ];
    } finally {
        $zip->close();
    }
}

function ktv_roster_database_boolean(mixed $value): bool
{
    if (is_bool($value)) {
        return $value;
    }
    if (is_int($value)) {
        return $value === 1;
    }
    return in_array(strtolower(trim((string)$value)), ['1', 't', 'true', 'yes', 'y', 'on'], true);
}

function ktv_roster_compact_change(array $row): array
{
    return [
        'employee_id' => $row['employee_id'] ?? null,
        'display_name' => $row['display_name'] ?? null,
        'email' => $row['email'] ?? null,
        'region' => $row['dashboard_region'] ?? null,
        'branch' => $row['branch'] ?? null,
        'class_code' => $row['class_code'] ?? null,
        'source_row' => $row['source_row'] ?? null,
    ];
}

function ktv_roster_comparable_value(string $field, mixed $value): mixed
{
    if ($field === 'is_terminated') {
        return ktv_roster_database_boolean($value);
    }
    if ($value === null) {
        return null;
    }
    $text = trim((string)$value);
    if ($text === '') {
        return null;
    }
    if ($field === 'role') {
        return rbac_normalize_role_code($text) ?? strtoupper($text);
    }
    return $field === 'email' ? strtolower($text) : $text;
}

function ktv_roster_field_changes(array $existing, array $row, array $unit, ?string $targetRole = null): array
{
    $desired = [
        'email' => $row['email'],
        'display_name' => $row['display_name'],
        'employee_id' => $row['employee_id'],
        'job_title' => $row['job_title'],
        'class_code' => $row['class_code'],
        'unit_id' => $unit['unit_id'],
        'unit_code' => $unit['unit_code'],
        'unit_name' => $unit['unit_name'],
        'region_code' => $unit['region_code'],
        'dashboard_region' => (string)($unit['dashboard_group'] ?: $unit['region_name']),
        'region_id' => $unit['region_id'],
        'employee_source' => KTV_ROSTER_IMPORT_SOURCE,
    ];
    if ($targetRole !== null) {
        $desired['role'] = $targetRole;
    }
    $changes = [];
    foreach ($desired as $field => $newValue) {
        $oldComparable = ktv_roster_comparable_value($field, $existing[$field] ?? null);
        $newComparable = ktv_roster_comparable_value($field, $newValue);
        if ($oldComparable === $newComparable) {
            continue;
        }
        $changes[$field] = [
            'from' => $oldComparable,
            'to' => $newComparable,
        ];
    }
    return $changes;
}

function ktv_roster_change_with_fields(array $row, array $fields): array
{
    $change = ktv_roster_compact_change($row);
    $change['fields'] = $fields;
    return $change;
}

function ktv_roster_load_unit_cache(PDO $pdo): array
{
    $stmt = $pdo->query(
        <<<'SQL'
        SELECT unit.unit_id, unit.unit_code, unit.unit_name,
               region.region_id, region.region_code, region.region_name,
               region.dashboard_group
          FROM org_units unit
          JOIN regions region ON region.region_id = unit.region_id
         WHERE unit.is_active = TRUE
           AND region.is_active = TRUE
         ORDER BY unit.unit_code
        SQL
    );
    $cache = [];
    foreach ($stmt->fetchAll() as $unit) {
        $unitCode = strtoupper(trim((string)($unit['unit_code'] ?? '')));
        if ($unitCode !== '') {
            $cache[$unitCode] = $unit;
        }
    }
    return $cache;
}

function ktv_roster_resolve_unit(array $row, array $cache): array
{
    $unitCode = strtoupper(trim((string)($row['unit_code'] ?? '')));
    if ($unitCode === '') {
        throw new RuntimeException('Unit code is required and must exist in the organization catalog.');
    }
    $unit = $cache[$unitCode] ?? null;
    if (!is_array($unit)) {
        throw new RuntimeException("Unsupported unit code: $unitCode.");
    }
    $sourceRegion = strtoupper(trim((string)($row['region_code'] ?? '')));
    $catalogRegion = strtoupper(trim((string)($unit['region_code'] ?? '')));
    $allowedRegions = KTV_ROSTER_REGION_FAMILIES[$sourceRegion] ?? [$sourceRegion];
    if ($sourceRegion === '' || !in_array($catalogRegion, $allowedRegions, true)) {
        throw new RuntimeException(
            "Unit $unitCode belongs to region $catalogRegion, not $sourceRegion."
        );
    }

    return $unit;
}

function ktv_roster_load_user_match_cache(PDO $pdo, array $rows, bool $forUpdate): array
{
    $cache = [
        'by_employee_id' => [],
        'by_email' => [],
    ];
    if (!$rows) {
        return $cache;
    }

    $lookupRows = array_map(static fn(array $row): array => [
        'employee_id' => (string)$row['employee_id'],
        'email' => strtolower((string)$row['email']),
    ], $rows);
    $encodedRows = json_encode($lookupRows, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
    $sql = <<<'SQL'
        SELECT existing_user.user_id,
               existing_user.email,
               existing_user.employee_id,
               existing_user.display_name,
               existing_user.job_title,
               existing_user.is_terminated,
               existing_user.termination_date,
               existing_user.termination_reason,
               existing_user.employee_source,
               existing_user.employee_seed_batch,
               existing_user.role,
               existing_user.dashboard_region,
               existing_user.class_code,
               existing_user.unit_id,
               existing_user.unit_code,
               existing_user.unit_name,
               existing_user.region_code,
               existing_user.region_id
          FROM users AS existing_user
         WHERE EXISTS (
               SELECT 1
                 FROM jsonb_to_recordset(CAST(:roster_rows AS jsonb))
                      AS roster_row(employee_id text, email text)
                WHERE existing_user.employee_id = roster_row.employee_id
                   OR LOWER(existing_user.email) = roster_row.email
         )
        SQL;
    if ($forUpdate) {
        $sql .= ' FOR UPDATE OF existing_user';
    }
    $stmt = $pdo->prepare($sql);
    $stmt->execute(['roster_rows' => $encodedRows]);

    foreach ($stmt->fetchAll() as $user) {
        $employeeId = trim((string)($user['employee_id'] ?? ''));
        $email = strtolower(trim((string)($user['email'] ?? '')));
        if ($employeeId !== '') {
            $cache['by_employee_id'][$employeeId][] = $user;
        }
        if ($email !== '') {
            $cache['by_email'][$email][] = $user;
        }
    }
    return $cache;
}

function ktv_roster_cached_user_matches(array $cache, array $row): array
{
    $matches = [];
    $employeeId = (string)$row['employee_id'];
    $email = strtolower((string)$row['email']);
    foreach (array_merge(
        $cache['by_employee_id'][$employeeId] ?? [],
        $cache['by_email'][$email] ?? []
    ) as $match) {
        $userId = (string)($match['user_id'] ?? '');
        if ($userId !== '') {
            $matches[$userId] = $match;
        }
    }
    return array_values($matches);
}

function ktv_roster_find_matching_user(PDO $pdo, array $row, bool $forUpdate): array
{
    $sql = 'SELECT user_id, email, employee_id, display_name, is_terminated, employee_source
              FROM users
             WHERE employee_id = :employee_id
                OR LOWER(email) = LOWER(:email)';
    if ($forUpdate) {
        $sql .= ' FOR UPDATE';
    }
    $stmt = $pdo->prepare($sql);
    $stmt->execute([
        'employee_id' => $row['employee_id'],
        'email' => $row['email'],
    ]);
    return $stmt->fetchAll();
}

function sync_ktv_roster(
    PDO $pdo,
    array $rows,
    string $batch,
    bool $dryRun = false,
    bool $allowTermination = true,
    array $actor = [],
    ?array $preloadedUnitCache = null
): array
{
    $totalRows = count($rows);
    $result = [
        'batch_id' => $batch,
        'dryRun' => $dryRun,
        'dry_run' => $dryRun,
        'totalRows' => $totalRows,
        'total_rows' => $totalRows,
        'activeRows' => count($rows),
        'active_rows' => count($rows),
        'terminationRows' => 0,
        'termination_rows' => 0,
        'importMode' => 'snapshot',
        'import_mode' => 'snapshot',
        'terminationMode' => 'missing',
        'termination_mode' => 'missing',
        'inserted' => 0,
        'updated' => 0,
        'unchanged' => 0,
        'terminated' => 0,
        'reactivated' => 0,
        'promoted_to_branch_admin' => 0,
        'promotedToBranchAdmin' => 0,
        'demoted_to_ktv' => 0,
        'demotedToKtv' => 0,
        'directory_synced' => 0,
        'directorySynced' => 0,
        'protected_privileged' => 0,
        'protectedPrivileged' => 0,
        'errors' => [],
        'changes' => [
            'inserted' => [],
            'updated' => [],
            'terminated' => [],
            'reactivated' => [],
            'promoted_to_branch_admin' => [],
            'demoted_to_ktv' => [],
            'protected_privileged' => [],
        ],
    ];

    $activeEmployeeIds = [];
    $activeEmails = [];
    $unitCache = $preloadedUnitCache ?? ktv_roster_load_unit_cache($pdo);
    $userMatchCache = ktv_roster_load_user_match_cache(
        $pdo,
        $rows,
        !$dryRun
    );

    $rowsToInsert = [];
    $rowsToUpdate = [];
    $directorySyncEntries = [];
    $incomingKtvCount = 0;
    $incomingAdminCount = 0;

    foreach ($rows as $row) {
        $activeEmployeeIds[$row['employee_id']] = true;
        $activeEmails[strtolower((string)$row['email'])] = true;

        try {
            $unit = ktv_roster_resolve_unit($row, $unitCache);
            $regionId = (string)$unit['region_id'];
            $row['unit_code'] = (string)$unit['unit_code'];
            $row['unit_name'] = (string)$unit['unit_name'];
            $row['region_code'] = (string)$unit['region_code'];
            $row['dashboard_region'] = (string)($unit['dashboard_group'] ?: $unit['region_name']);
            $row['branch'] = (string)$unit['unit_name'];
            $matches = ktv_roster_cached_user_matches($userMatchCache, $row);
            $userIds = array_values(array_unique(array_map(static fn(array $match): string => (string)$match['user_id'], $matches)));
            if (count($userIds) > 1) {
                $result['errors'][] = [
                    'row' => $row['source_row'] ?? null,
                    'employee_id' => $row['employee_id'],
                    'email' => $row['email'],
                    'message' => 'Empl ID and Email are currently assigned to different users.',
                ];
                continue;
            }

            $existing = $matches[0] ?? null;
            if ($existing && !empty($existing['employee_id']) && (string)$existing['employee_id'] !== (string)$row['employee_id']) {
                $result['errors'][] = [
                    'row' => $row['source_row'] ?? null,
                    'employee_id' => $row['employee_id'],
                    'email' => $row['email'],
                    'message' => 'Email already belongs to another Empl ID: ' . $existing['employee_id'],
                ];
                continue;
            }

            if ($existing && array_key_exists('_has_class_code', $row) && $row['_has_class_code'] === false) {
                $row['class_code'] = $existing['class_code'] ?? null;
            }

            $branchCode = directory_extract_branch_code_from_unit($row['unit_code'], $row['region_code']);
            if (!empty($row['classified_role']) && in_array($row['classified_role'], ['ADMIN_BRANCH', 'KTV'], true)) {
                $desiredRole = $row['classified_role'];
            } else {
                $classified = ktv_roster_classify_job_title(
                    $row['job_title'] ?? null,
                    $row['display_name'] ?? null,
                    $row['region_code'] ?? null,
                    $row['unit_code'] ?? null,
                    $branchCode
                );
                $desiredRole = ($classified['role'] === 'ADMIN_BRANCH') ? 'ADMIN_BRANCH' : 'KTV';
            }
            if ($desiredRole === 'ADMIN_BRANCH') {
                $incomingAdminCount++;
            } else {
                $incomingKtvCount++;
            }

            $existingRole = null;
            if ($existing) {
                $existingRole = rbac_normalize_role_code($existing['role'] ?? null);
                if ($existingRole === null) {
                    $result['errors'][] = [
                        'row' => $row['source_row'] ?? null,
                        'employee_id' => $row['employee_id'],
                        'email' => $row['email'],
                        'message' => 'Empl ID or Email belongs to a user with an unsupported role.',
                    ];
                    continue;
                }
            }

            if ($existing && in_array($existingRole, DIRECTORY_PROTECTED_ROLES, true)) {
                $targetRole = $existingRole;
                $result['protected_privileged']++;
                $result['protectedPrivileged']++;
                if (count($result['changes']['protected_privileged']) < 100) {
                    $result['changes']['protected_privileged'][] = ktv_roster_change_with_fields($row, [
                        'role' => ['from' => $existingRole, 'to' => $existingRole . ' (giữ nguyên quyền cao)'],
                    ]);
                }
            } else {
                $targetRole = $desiredRole;
                if ($targetRole === 'ADMIN_BRANCH' && (!$existing || $existingRole !== 'ADMIN_BRANCH')) {
                    $result['promoted_to_branch_admin']++;
                    $result['promotedToBranchAdmin']++;
                    if (count($result['changes']['promoted_to_branch_admin']) < 200) {
                        $result['changes']['promoted_to_branch_admin'][] = ktv_roster_change_with_fields($row, [
                            'role' => ['from' => $existingRole ?? 'Mới', 'to' => 'ADMIN_BRANCH'],
                            'branch' => ['from' => $existing['unit_code'] ?? null, 'to' => $branchCode],
                        ]);
                    }
                } elseif ($existing && $existingRole === 'ADMIN_BRANCH' && $targetRole === 'KTV') {
                    $result['demoted_to_ktv']++;
                    $result['demotedToKtv']++;
                    if (count($result['changes']['demoted_to_ktv']) < 200) {
                        $result['changes']['demoted_to_ktv'][] = ktv_roster_change_with_fields($row, [
                            'role' => ['from' => 'ADMIN_BRANCH', 'to' => 'KTV'],
                        ]);
                    }
                }
            }

            if ($targetRole === 'ADMIN_BRANCH') {
                $result['directory_synced']++;
                $result['directorySynced']++;
                $directorySyncEntries[] = [
                    'external_id' => $row['employee_id'],
                    'branch_code' => $branchCode,
                    'full_name' => $row['display_name'],
                    'job_title' => $row['job_title'],
                    'email' => $row['email'],
                    'is_active' => true,
                    'user_id' => $existing['user_id'] ?? null,
                ];
            } elseif ($existing && $existingRole === 'ADMIN_BRANCH' && $targetRole === 'KTV') {
                $result['directory_synced']++;
                $result['directorySynced']++;
                $directorySyncEntries[] = [
                    'external_id' => $row['employee_id'],
                    'branch_code' => $branchCode,
                    'full_name' => $row['display_name'],
                    'job_title' => $row['job_title'],
                    'email' => $row['email'],
                    'is_active' => false,
                    'user_id' => $existing['user_id'] ?? null,
                ];
            }

            $parameters = [
                'email' => $row['email'],
                'display_name' => $row['display_name'],
                'role' => $targetRole,
                'employee_id' => $row['employee_id'],
                'job_title' => $row['job_title'],
                'class_code' => $row['class_code'],
                'unit_id' => $unit['unit_id'],
                'unit_code' => $row['unit_code'],
                'unit_name' => $row['unit_name'],
                'region_code' => $row['region_code'],
                'dashboard_region' => $row['dashboard_region'],
                'region_id' => $regionId,
                'employee_source' => KTV_ROSTER_IMPORT_SOURCE,
                'employee_seed_batch' => $batch,
            ];

            if (!$existing) {
                $result['inserted']++;
                $result['changes']['inserted'][] = ktv_roster_compact_change($row);
                if (!$dryRun) {
                    $rowsToInsert[] = $parameters;
                }
                continue;
            }

            $wasTerminated = ktv_roster_database_boolean($existing['is_terminated'] ?? false);
            $fieldChanges = ktv_roster_field_changes($existing, $row, $unit, $targetRole);
            if ($wasTerminated) {
                $fieldChanges['is_terminated'] = ['from' => true, 'to' => false];
                if (($existing['termination_date'] ?? null) !== null) {
                    $fieldChanges['termination_date'] = [
                        'from' => $existing['termination_date'],
                        'to' => null,
                    ];
                }
                if (($existing['termination_reason'] ?? null) !== null) {
                    $fieldChanges['termination_reason'] = [
                        'from' => $existing['termination_reason'],
                        'to' => null,
                    ];
                }
                $result['reactivated']++;
                $result['changes']['reactivated'][] = ktv_roster_change_with_fields($row, $fieldChanges);
            } elseif ($fieldChanges) {
                $result['updated']++;
                $result['changes']['updated'][] = ktv_roster_change_with_fields($row, $fieldChanges);
            } else {
                $result['unchanged']++;
                continue;
            }
            if (!$dryRun) {
                $parameters['user_id'] = (string)$existing['user_id'];
                $rowsToUpdate[] = $parameters;
            }
        } catch (Throwable $exception) {
            $result['errors'][] = [
                'row' => $row['source_row'] ?? null,
                'employee_id' => $row['employee_id'] ?? null,
                'email' => $row['email'] ?? null,
                'message' => $exception->getMessage(),
            ];
        }
    }

    $terminationDate = (new DateTimeImmutable('now', new DateTimeZone(normalize_app_timezone(env_value('APP_TIMEZONE')))))->format('Y-m-d');
    $terminationReason = 'Không có trong danh sách import ngày ' . $terminationDate;

    $terminationCandidates = [];
    if ($incomingKtvCount === 0 && $incomingAdminCount > 0) {
        $result['terminationMode'] = 'admin_only_preserve_ktv';
        $result['termination_mode'] = 'admin_only_preserve_ktv';
        $result['ktv_termination_skipped'] = true;
        $result['ktvTerminationSkipped'] = true;
    } else {
        $result['ktv_termination_skipped'] = false;
        $result['ktvTerminationSkipped'] = false;
        $sql = 'SELECT user_id, employee_id, email, display_name, dashboard_region, class_code,
                       role, is_terminated, termination_date, termination_reason,
                       employee_source, employee_seed_batch, unit_code, region_code, job_title
                  FROM users
                 WHERE (
                       UPPER(BTRIM(role)) IN (\'KTV\', \'USER\')
                       OR (UPPER(BTRIM(role)) IN (\'ADMIN_BRANCH\', \'ADMIN_SOC\') AND employee_source = :import_source)
                 )
                   AND is_terminated = FALSE';
        if (!$dryRun) {
            $sql .= ' FOR UPDATE';
        }
        $stmt = $pdo->prepare($sql);
        $stmt->execute(['import_source' => KTV_ROSTER_IMPORT_SOURCE]);
        foreach ($stmt->fetchAll() as $managed) {
            $employeeId = (string)($managed['employee_id'] ?? '');
            $email = strtolower((string)($managed['email'] ?? ''));
            if (($employeeId !== '' && isset($activeEmployeeIds[$employeeId]))
                || ($email !== '' && isset($activeEmails[$email]))) {
                continue;
            }
            $terminationCandidates[] = $managed;
        }
    }

    $userIdsToTerminate = [];
    foreach ($terminationCandidates as $managed) {
        $employeeId = (string)($managed['employee_id'] ?? '');
        $managedRole = rbac_normalize_role_code($managed['role'] ?? null);
        if ($managedRole === 'ADMIN_BRANCH' && !empty($managed['email'])) {
            $directorySyncEntries[] = [
                'external_id' => $employeeId !== '' ? $employeeId : null,
                'branch_code' => directory_extract_branch_code_from_unit($managed['unit_code'] ?? '', $managed['region_code'] ?? ''),
                'full_name' => (string)($managed['display_name'] ?? ''),
                'job_title' => $managed['job_title'] ?? null,
                'email' => (string)$managed['email'],
                'is_active' => false,
                'user_id' => (string)($managed['user_id'] ?? ''),
            ];
        }
        $result['terminated']++;
        $result['changes']['terminated'][] = [
            'employee_id' => $employeeId,
            'display_name' => $managed['display_name'] ?? null,
            'email' => $managed['email'] ?? null,
            'region' => $managed['dashboard_region'] ?? null,
            'class_code' => $managed['class_code'] ?? null,
            'source_row' => $managed['source_row'] ?? null,
            'source_sheet' => $managed['source_sheet'] ?? null,
            'fields' => [
                'is_terminated' => ['from' => false, 'to' => true],
                'termination_date' => [
                    'from' => $managed['termination_date'] ?? null,
                    'to' => $terminationDate,
                ],
                'termination_reason' => [
                    'from' => $managed['termination_reason'] ?? null,
                    'to' => $terminationReason,
                ],
                'employee_seed_batch' => [
                    'from' => $managed['employee_seed_batch'] ?? null,
                    'to' => $batch,
                ],
            ],
        ];
        if (!$dryRun) {
            $userIdsToTerminate[] = (string)$managed['user_id'];
        }
    }

    $canCommitWrites = !$dryRun
        && !$result['errors']
        && ($allowTermination || $result['terminated'] === 0);

    if ($canCommitWrites) {
        if ($rowsToInsert) {
            $batchInsert = $pdo->prepare(
                <<<'SQL'
                INSERT INTO users (
                    email, display_name, role, iam_profile,
                    employee_id, job_title,
                    class_code, is_terminated, termination_date, termination_reason,
                    unit_id, unit_code, unit_name, region_code, dashboard_region, region_id,
                    employee_source, employee_seed_batch, employee_synced_at,
                    created_at, updated_at
                )
                SELECT r.email, r.display_name, r.role, '{}'::jsonb,
                       r.employee_id, r.job_title,
                       r.class_code, FALSE, NULL, NULL,
                       r.unit_id, r.unit_code, r.unit_name, r.region_code, r.dashboard_region, r.region_id,
                       r.employee_source, r.employee_seed_batch, NOW(),
                       NOW(), NOW()
                  FROM jsonb_to_recordset(CAST(:rows AS jsonb)) AS r(
                      email text,
                      display_name text,
                      role text,
                      employee_id text,
                      job_title text,
                      class_code text,
                      unit_id uuid,
                      unit_code text,
                      unit_name text,
                      region_code text,
                      dashboard_region text,
                      region_id uuid,
                      employee_source text,
                      employee_seed_batch text
                  )
                SQL
            );
            foreach (array_chunk($rowsToInsert, 250) as $chunk) {
                $batchInsert->execute([
                    'rows' => json_encode($chunk, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
                ]);
            }
        }

        if ($rowsToUpdate) {
            $batchUpdate = $pdo->prepare(
                <<<'SQL'
                UPDATE users u
                   SET email = r.email,
                       display_name = r.display_name,
                       role = r.role,
                       employee_id = r.employee_id,
                       job_title = r.job_title,
                       class_code = r.class_code,
                       is_terminated = FALSE,
                       termination_date = NULL,
                       termination_reason = NULL,
                       unit_id = r.unit_id,
                       unit_code = r.unit_code,
                       unit_name = r.unit_name,
                       region_code = r.region_code,
                       dashboard_region = r.dashboard_region,
                       region_id = r.region_id,
                       employee_source = r.employee_source,
                       employee_seed_batch = r.employee_seed_batch,
                       employee_synced_at = NOW(),
                       updated_at = NOW()
                  FROM jsonb_to_recordset(CAST(:rows AS jsonb)) AS r(
                      user_id uuid,
                      email text,
                      display_name text,
                      role text,
                      employee_id text,
                      job_title text,
                      class_code text,
                      unit_id uuid,
                      unit_code text,
                      unit_name text,
                      region_code text,
                      dashboard_region text,
                      region_id uuid,
                      employee_source text,
                      employee_seed_batch text
                  )
                 WHERE u.user_id = r.user_id
                SQL
            );
            foreach (array_chunk($rowsToUpdate, 250) as $chunk) {
                $batchUpdate->execute([
                    'rows' => json_encode($chunk, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
                ]);
            }
        }

        if ($userIdsToTerminate) {
            $batchTerminate = $pdo->prepare(
                <<<'SQL'
                UPDATE users
                   SET is_terminated = TRUE,
                       termination_date = :termination_date,
                       termination_reason = :termination_reason,
                       employee_seed_batch = :employee_seed_batch,
                       employee_synced_at = NOW(),
                       updated_at = NOW()
                 WHERE user_id IN (
                     SELECT CAST(value AS uuid)
                       FROM jsonb_array_elements_text(CAST(:user_ids AS jsonb)) AS item(value)
                 )
                SQL
            );
            foreach (array_chunk($userIdsToTerminate, 500) as $chunk) {
                $batchTerminate->execute([
                    'termination_date' => $terminationDate,
                    'termination_reason' => $terminationReason,
                    'employee_seed_batch' => $batch,
                    'user_ids' => json_encode($chunk, JSON_THROW_ON_ERROR),
                ]);
            }
        }

        if ($directorySyncEntries) {
            directory_upsert_from_roster_entries($pdo, $directorySyncEntries, $actor);
        }

        $syncSnapshots = $pdo->prepare(
            <<<'SQL'
            UPDATE lab_assignments assignment
               SET unit_id_snapshot = roster.unit_id,
                   region_id_snapshot = roster.region_id,
                   updated_at = NOW()
              FROM class_enrollments enrollment
              JOIN users roster ON roster.user_id = enrollment.user_id
             WHERE enrollment.enrollment_id = assignment.enrollment_id
               AND roster.employee_seed_batch = :batch
               AND (
                   assignment.unit_id_snapshot IS DISTINCT FROM roster.unit_id
                   OR assignment.region_id_snapshot IS DISTINCT FROM roster.region_id
               )
            SQL
        );
        $syncSnapshots->execute(['batch' => $batch]);
    }

    $result['error_count'] = count($result['errors']);
    $result['errorCount'] = count($result['errors']);
    return $result;
}

function ktv_roster_existing_imported_by(PDO $pdo, ?string $userId): ?string
{
    if (!$userId) {
        return null;
    }
    $stmt = $pdo->prepare('SELECT user_id FROM users WHERE user_id = :user_id');
    $stmt->execute(['user_id' => $userId]);
    $found = $stmt->fetchColumn();
    return is_string($found) && $found !== '' ? $found : null;
}

function ktv_roster_log_import(PDO $pdo, array $result, ?string $importedBy, ?string $fileName): void
{
    $stmt = $pdo->prepare(
        <<<'SQL'
        INSERT INTO roster_import_log (
            batch_id, imported_by, file_name, total_rows,
            inserted, updated, unchanged, terminated, reactivated,
            status, error_count, error_details, change_details, imported_at
        ) VALUES (
            :batch_id, :imported_by, :file_name, :total_rows,
            :inserted, :updated, :unchanged, :terminated, :reactivated,
            :status, :error_count, CAST(:error_details AS jsonb), CAST(:change_details AS jsonb), NOW()
        )
        ON CONFLICT (batch_id) DO UPDATE SET
            imported_by = EXCLUDED.imported_by,
            file_name = EXCLUDED.file_name,
            total_rows = EXCLUDED.total_rows,
            inserted = EXCLUDED.inserted,
            updated = EXCLUDED.updated,
            unchanged = EXCLUDED.unchanged,
            terminated = EXCLUDED.terminated,
            reactivated = EXCLUDED.reactivated,
            status = EXCLUDED.status,
            error_count = EXCLUDED.error_count,
            error_details = EXCLUDED.error_details,
            change_details = EXCLUDED.change_details,
            imported_at = NOW()
        SQL
    );
    $stmt->execute([
        'batch_id' => $result['batch_id'],
        'imported_by' => $importedBy,
        'file_name' => $fileName,
        'total_rows' => $result['total_rows'] ?? $result['totalRows'] ?? 0,
        'inserted' => $result['inserted'] ?? 0,
        'updated' => $result['updated'] ?? 0,
        'unchanged' => $result['unchanged'] ?? 0,
        'terminated' => $result['terminated'] ?? 0,
        'reactivated' => $result['reactivated'] ?? 0,
        'status' => ($result['status'] ?? 'success') === 'failed' ? 'failed' : 'success',
        'error_count' => $result['error_count'] ?? 0,
        'error_details' => json_encode($result['errors'] ?? [], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        'change_details' => json_encode($result['changes'] ?? [], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
    ]);
}

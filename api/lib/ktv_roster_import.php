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
    'Department Level 4' => 'child_department_3',
    'Ghi chú xếp lớp' => 'class_code',
];

const KTV_ROSTER_EXCLUDED_BU_BRANCH_CODES = [
    'HO',
    'TINPNC',
    'FTELHCM',
    'FTP',
    'INFMN',
    'HNTC',
    'SGTC',
];

const KTV_ROSTER_NON_REPORTABLE_TECH_KEYWORDS = [
    'ha tang',
    'ky thuat ftth',
    'kiem tra thiet bi',
    'ky thuat van hanh',
];

const KTV_ROSTER_CHANGE_PREVIEW_CAP = 200;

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
    'giam sat va cai tien',
    'ho tro ky thuat',
    'cham soc khach hang',
    'ky thuat nghiep vu',
];

function ktv_roster_map_admin_title(?string $rawJobTitle, ?string $displayName = null, string $l1 = '', string $l2 = ''): ?array
{
    if (directory_is_test_title($rawJobTitle, $displayName)) {
        return null;
    }
    $trimmed = trim((string)$rawJobTitle);
    $norm = directory_normalize_vietnamese($trimmed);
    if ($norm === '') {
        return null;
    }

    if ($norm === 'ql chi nhanh') {
        return ['display_title' => 'Giám đốc Chi nhánh', 'category' => 'ql_chi_nhanh'];
    }
    if ($norm === 'ql quan ly doi tac') {
        return ['display_title' => 'Trưởng phòng Kỹ thuật', 'category' => 'ql_quan_ly_doi_tac'];
    }
    if ($norm === 'ql ky thuat he thong mang') {
        return ['display_title' => 'Trưởng phòng Kỹ thuật', 'category' => 'ql_ky_thuat_he_thong_mang'];
    }
    if ($norm === 'doi truong trien khai bao tri') {
        return ['display_title' => 'Đội trưởng Triển khai bảo trì', 'category' => 'doi_truong_tkbt'];
    }

    $l1Upper = strtoupper(trim($l1));
    $l2Upper = strtoupper(trim($l2));
    $isSocContext = ($l1Upper === 'FTELSCU' && $l2Upper === 'SOC')
        || in_array($l1Upper, RBAC_SOC_REGION_CODES, true);
    if ($isSocContext && str_starts_with($norm, 'ql ')) {
        return ['display_title' => $trimmed, 'category' => 'soc_manager'];
    }

    if (directory_is_branch_admin_title($trimmed, $displayName)) {
        return ['display_title' => $trimmed, 'category' => 'legacy_branch_admin'];
    }

    return null;
}

function ktv_roster_is_reportable_ktv_title(?string $jobTitle, bool $isSocContext = false): bool
{
    if (directory_is_test_title($jobTitle, null)) {
        return false;
    }
    $norm = directory_normalize_vietnamese($jobTitle);
    if ($norm === '') {
        return true;
    }
    if ($isSocContext) {
        $socExcluded = ['lai xe', 'tai xe', 'hanh chinh', 'ke toan', 'tap vu', 'bao ve', 'ha tang', 'kinh doanh', 'ban hang', 'thu kho'];
        foreach ($socExcluded as $keyword) {
            if (str_contains($norm, $keyword)) {
                return false;
            }
        }
        return true;
    }
    foreach (KTV_ROSTER_EXCLUDED_TITLE_KEYWORDS as $keyword) {
        if (str_contains($norm, $keyword)) {
            return false;
        }
    }
    foreach (KTV_ROSTER_NON_REPORTABLE_TECH_KEYWORDS as $keyword) {
        if (str_contains($norm, $keyword)) {
            return false;
        }
    }
    if (preg_match('/\bktv\b/', $norm) === 1) {
        return true;
    }
    foreach (KTV_ROSTER_KTV_TITLE_KEYWORDS as $keyword) {
        if (str_contains($norm, $keyword)) {
            return true;
        }
    }
    if (str_contains($norm, 'ho tro ky thuat')) {
        return true;
    }
    return false;
}

function ktv_roster_pick_primary_unit(array $matchedUnits, string $l3 = '', string $l4 = ''): ?array
{
    if (!$matchedUnits) {
        return null;
    }
    $l4Upper = strtoupper(trim($l4));
    $l3Upper = strtoupper(trim($l3));

    if ($l4Upper !== '') {
        foreach ($matchedUnits as $unit) {
            if (strtoupper(trim((string)($unit['unit_code'] ?? ''))) === $l4Upper) {
                return $unit;
            }
        }
    }
    if ($l3Upper !== '') {
        foreach ($matchedUnits as $unit) {
            if (strtoupper(trim((string)($unit['unit_code'] ?? ''))) === $l3Upper) {
                return $unit;
            }
        }
        // Match numbered sub-branch suffix such as QNH2BT -> TQNH2 or HN01BT1 -> THN01
        if (preg_match('/^([A-Z]{2,4}\d{1,2})/', $l3Upper, $m)) {
            $prefix = $m[1];
            foreach ($matchedUnits as $unit) {
                $uc = strtoupper(trim((string)($unit['unit_code'] ?? '')));
                if ($uc === 'T' . $prefix || $uc === 'P' . $prefix || $uc === $prefix) {
                    return $unit;
                }
            }
        }
    }
    // Prefer non-USR base unit code for cleaner representative unit assignment
    foreach ($matchedUnits as $unit) {
        $uc = strtoupper(trim((string)($unit['unit_code'] ?? '')));
        if ($uc !== '' && !str_contains($uc, 'USR')) {
            return $unit;
        }
    }
    return $matchedUnits[0];
}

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
        'email', 'mail', 'work email', 'business email', 'email cong viec', 'email fpt' => 'email',
        'job title vn', 'job title', 'chuc danh vn', 'chuc danh', 'chuc vu', 'vi tri', 'vi tri cong viec' => 'job_title',
        'branch' => 'branch',
        'parent department', 'parent dept', 'department level 1', 'phong ban cap 1', 'vung', 'khoi' => 'parent_department',
        'child department 1', 'child dept 1', 'department level 2', 'phong ban cap 2', 'don vi 1', 'phong ban 1' => 'child_department_1',
        'child department 2', 'child dept 2', 'department level 3', 'phong ban cap 3', 'don vi 2', 'phong ban 2' => 'child_department_2',
        'child department 3', 'child dept 3', 'department level 4', 'phong ban cap 4', 'don vi 3', 'phong ban 3' => 'child_department_3',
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
        unset($contents);
        throw new RuntimeException('Unable to parse XLSX shared strings.');
    }
    $strings = [];
    try {
        while ($reader->read()) {
            if ($reader->nodeType !== XMLReader::ELEMENT || $reader->localName !== 'si') {
                continue;
            }
            $text = '';
            if (!$reader->isEmptyElement) {
                $depth = $reader->depth;
                while ($reader->read() && !($reader->nodeType === XMLReader::END_ELEMENT && $reader->localName === 'si' && $reader->depth === $depth)) {
                    if ($reader->nodeType === XMLReader::ELEMENT && $reader->localName === 't') {
                        $text .= $reader->readString();
                    }
                }
            }
            $strings[] = $text;
        }
    } finally {
        $reader->close();
        unset($contents);
    }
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
        unset($sheetXml);
        return false;
    }
    try {
        $scanned = 0;
        while ($reader->read()) {
            if ($reader->nodeType !== XMLReader::ELEMENT || $reader->localName !== 'row') {
                continue;
            }
            $rowNumber = (int)($reader->getAttribute('r') ?: ($scanned + 1));
            $scanned++;
            if ($rowNumber > 15 || $scanned > 15) {
                break;
            }
            $foundFields = [];
            if (!$reader->isEmptyElement) {
                $rowDepth = $reader->depth;
                while ($reader->read() && !($reader->nodeType === XMLReader::END_ELEMENT && $reader->localName === 'row' && $reader->depth === $rowDepth)) {
                    if ($reader->nodeType !== XMLReader::ELEMENT || $reader->localName !== 'c') {
                        continue;
                    }
                    $type = (string)$reader->getAttribute('t');
                    $val = '';
                    if (!$reader->isEmptyElement) {
                        $cellDepth = $reader->depth;
                        while ($reader->read() && !($reader->nodeType === XMLReader::END_ELEMENT && $reader->localName === 'c' && $reader->depth === $cellDepth)) {
                            if ($reader->nodeType === XMLReader::ELEMENT && $reader->localName === 'v') {
                                $raw = $reader->readString();
                                $val = ($type === 's')
                                    ? ($sharedStrings[(int)$raw] ?? '')
                                    : (($type === 'b') ? ($raw === '1' ? 'TRUE' : 'FALSE') : $raw);
                            } elseif ($reader->nodeType === XMLReader::ELEMENT && $reader->localName === 't') {
                                $val .= $reader->readString();
                            }
                        }
                    }
                    $field = ktv_roster_header_field($val);
                    if ($field !== null) {
                        $foundFields[$field] = true;
                    }
                }
            }
            if (isset($foundFields['employee_id'], $foundFields['email'], $foundFields['parent_department'])) {
                return true;
            }
        }
    } finally {
        $reader->close();
        unset($sheetXml);
    }
    return false;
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

function ktv_roster_normalize_hrm_row(array $row, int $rowNumber): array
{
    $employeeId = trim((string)($row['employee_id'] ?? ''));
    $email = strtolower(trim((string)($row['email'] ?? '')));
    $displayName = trim((string)($row['display_name'] ?? ''));
    $l1 = strtoupper(trim((string)($row['parent_department'] ?? '')));
    $l2 = ktv_roster_nullable_text($row['child_department_1'] ?? null, 100);
    $l3 = ktv_roster_nullable_text($row['child_department_2'] ?? null, 100);
    $l4 = ktv_roster_nullable_text($row['child_department_3'] ?? null, 100);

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

    $preferredUnit = ktv_roster_nullable_text($row['unit_code'] ?? null, 100);
    $unitCode = $preferredUnit ?: ($l4 ?: ($l3 ?: ($l2 ?: ($l1 !== '' ? $l1 : null))));
    $regionCode = $l1 !== '' ? $l1 : 'FTEL';
    $dashboardRegion = KTV_ROSTER_DASHBOARD_REGIONS[$regionCode] ?? $regionCode;

    return [
        'employee_id' => $employeeId,
        'display_name' => $displayName,
        'email' => $email,
        'job_title' => ktv_roster_nullable_text($row['job_title'] ?? null),
        'branch' => ktv_roster_nullable_text($row['branch'] ?? null, 100) ?? $l2,
        'parent_department' => $l1,
        'child_department_1' => $l2,
        'child_department_2' => $l3,
        'child_department_3' => $l4,
        'class_code' => ktv_roster_nullable_text($row['class_code'] ?? null, 50),
        'unit_code' => $unitCode,
        'unit_name' => $unitCode,
        'region_code' => $regionCode,
        'dashboard_region' => $dashboardRegion,
        'source_row' => $rowNumber,
    ];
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
        unset($sheetXml);
        throw new RuntimeException('Unable to parse XLSX worksheet: ' . $sheetName);
    }

    $activeOrgUnits = $unitCache !== null ? array_values($unitCache) : null;
    $branchUnitsCache = [];
    $firstSocUnit = null;
    if ($unitCache !== null) {
        foreach ($unitCache as $u) {
            if (strtoupper(trim((string)($u['region_code'] ?? ''))) === 'SOC') {
                $firstSocUnit = $u;
                break;
            }
        }
        if ($firstSocUnit === null) {
            foreach ($unitCache as $u) {
                if (in_array(strtoupper(trim((string)($u['region_code'] ?? ''))), RBAC_SOC_REGION_CODES, true)) {
                    $firstSocUnit = $u;
                    break;
                }
            }
        }
    }

    $allowedFields = array_flip(array_values($requiredHeaders));
    $headerFieldsByIndex = [];
    $headers = [];
    $headerRowNumber = null;
    $isHrmMasterFormat = false;
    $metadataRowsChecked = 0;
    $rows = [];
    $errors = [];
    $seenEmployeeIds = [];
    $seenEmails = [];
    $scannedRows = 0;
    $skippedRows = 0;
    $ktvRows = 0;
    $nonReportableFtelRows = 0;
    $branchAdminRows = 0;
    $hasClassCodeColumn = false;
    $acceptedKtvTitles = [];
    $acceptedAdminTitles = [];
    $acceptedNonReportableGroups = [];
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

    $neededColLetters = [];
    $indexToLetter = static function (int $index): string {
        $letter = '';
        $n = $index + 1;
        while ($n > 0) {
            $rem = ($n - 1) % 26;
            $letter = chr(65 + $rem) . $letter;
            $n = intdiv($n - 1, 26);
        }
        return $letter;
    };

    try {
        $lastHeaderCandidateValues = [];
        $lastHeaderCandidateRow = 0;
        while ($reader->read()) {
            if ($reader->nodeType !== XMLReader::ELEMENT || $reader->localName !== 'row') {
                continue;
            }
            $rowNumber = (int)($reader->getAttribute('r') ?: 0);
            $values = [];
            $findingHeader = ($headerRowNumber === null);
            if (!$reader->isEmptyElement) {
                $rowDepth = $reader->depth;
                while ($reader->read() && !($reader->nodeType === XMLReader::END_ELEMENT && $reader->localName === 'row' && $reader->depth === $rowDepth)) {
                    if ($reader->nodeType !== XMLReader::ELEMENT || $reader->localName !== 'c') {
                        continue;
                    }
                    $ref = (string)$reader->getAttribute('r');
                    if ($ref === '') {
                        continue;
                    }
                    if (!$findingHeader) {
                        $colLetter = strtoupper(rtrim($ref, '0123456789'));
                        if (!isset($neededColLetters[$colLetter])) {
                            continue;
                        }
                        $index = $neededColLetters[$colLetter];
                    } else {
                        $index = ktv_roster_column_index($ref);
                    }
                    $type = (string)$reader->getAttribute('t');
                    $val = '';
                    if (!$reader->isEmptyElement) {
                        $cellDepth = $reader->depth;
                        while ($reader->read() && !($reader->nodeType === XMLReader::END_ELEMENT && $reader->localName === 'c' && $reader->depth === $cellDepth)) {
                            if ($reader->nodeType === XMLReader::ELEMENT && $reader->localName === 'v') {
                                $raw = $reader->readString();
                                $val = ($type === 's')
                                    ? ($sharedStrings[(int)$raw] ?? '')
                                    : (($type === 'b') ? ($raw === '1' ? 'TRUE' : 'FALSE') : $raw);
                            } elseif ($reader->nodeType === XMLReader::ELEMENT && $reader->localName === 't') {
                                $val .= $reader->readString();
                            }
                        }
                    }
                    $values[$index] = $val;
                }
            }

            if ($findingHeader) {
                if ($rowNumber === 1) {
                    $lastHeaderCandidateValues = $values;
                    $lastHeaderCandidateRow = 1;
                }
                if ($rowNumber > 15) {
                    $headerRowNumber = $lastHeaderCandidateRow ?: 1;
                    $values = $lastHeaderCandidateValues;
                } else {
                    $candidateMap = [];
                    $candidateNorms = [];
                    foreach ($values as $index => $value) {
                        $header = trim((string)$value);
                        if ($header === '') {
                            continue;
                        }
                        $candidateNorms[directory_normalize_vietnamese($header)] = true;
                        $mapped = isset($requiredHeaders[$header]) ? $requiredHeaders[$header] : ktv_roster_header_field($header);
                        if ($mapped !== null && isset($allowedFields[$mapped]) && !in_array($mapped, $candidateMap, true)) {
                            $candidateMap[$index] = $mapped;
                        }
                    }
                    $hasCore = in_array('employee_id', $candidateMap, true)
                        && in_array('display_name', $candidateMap, true)
                        && in_array('email', $candidateMap, true)
                        && in_array('parent_department', $candidateMap, true)
                        && (
                            in_array('child_department_1', $candidateMap, true)
                            || in_array('child_department_2', $candidateMap, true)
                            || in_array('child_department_3', $candidateMap, true)
                        );
                    if (!$hasCore) {
                        continue;
                    }
                    $headerRowNumber = $rowNumber;
                    $headers = array_map('trim', $values);
                    $headerFieldsByIndex = $candidateMap;
                    $neededColLetters = [];
                    foreach (array_keys($headerFieldsByIndex) as $colIdx) {
                        $neededColLetters[$indexToLetter((int)$colIdx)] = (int)$colIdx;
                    }
                    $hasClassCodeColumn = in_array('class_code', $headerFieldsByIndex, true);
                    $isHrmMasterFormat = $headerRowNumber > 1
                        || in_array('child_department_3', $headerFieldsByIndex, true)
                        || isset($candidateNorms['business email'])
                        || isset($candidateNorms['email cong viec'])
                        || isset($candidateNorms['department level 1'])
                        || isset($candidateNorms['phong ban cap 1']);
                    continue;
                }

                // Fallback validation when no valid header row was found in rows 1..15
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
                foreach ([
                    'employee_id' => 'Empl ID',
                    'display_name' => 'Name',
                    'email' => 'Email',
                    'job_title' => 'Job Title (VN)',
                    'parent_department' => 'Parent Department',
                ] as $field => $defaultLabel) {
                    if (isset($allowedFields[$field]) && !in_array($field, $headerFieldsByIndex, true)) {
                        $expectedHeader = array_search($field, $requiredHeaders, true);
                        $missing[] = is_string($expectedHeader) ? $expectedHeader : $defaultLabel;
                    }
                }
                if (
                    !in_array('child_department_1', $headerFieldsByIndex, true)
                    && !in_array('child_department_2', $headerFieldsByIndex, true)
                    && !in_array('child_department_3', $headerFieldsByIndex, true)
                ) {
                    $missing[] = 'Child Department 1 / Child Department 2';
                }
                if ($missing) {
                    $errors[] = [
                        'sheet' => $sheetName,
                        'row' => $headerRowNumber,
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
            $nonEmptyMapped = [];
            foreach (array_keys($headerFieldsByIndex) as $index) {
                $cellTrim = trim((string)($values[$index] ?? ''));
                if ($cellTrim !== '') {
                    $nonEmptyMapped[] = $cellTrim;
                }
            }
            if (!$nonEmptyMapped) {
                continue;
            }

            // Skip Vietnamese secondary header row (row 7) and column index row (row 8) in raw HRM exports.
            if ($isHrmMasterFormat && $metadataRowsChecked < 2 && $rowNumber <= ($headerRowNumber + 2)) {
                $metadataRowsChecked++;
                $aliasHits = 0;
                $allDigits = true;
                foreach ($nonEmptyMapped as $val) {
                    if (ktv_roster_header_field($val) !== null) {
                        $aliasHits++;
                    }
                    if (!preg_match('/^\d{1,3}$/', $val)) {
                        $allDigits = false;
                    }
                }
                if ($aliasHits >= 3 || $allDigits) {
                    continue;
                }
            }

            $scannedRows++;

            $raw = [];
            foreach ($headerFieldsByIndex as $index => $field) {
                $raw[$field] = $values[$index] ?? '';
            }

            $rawJobTitle = trim((string)($raw['job_title'] ?? ''));
            $rawName = trim((string)($raw['display_name'] ?? ''));
            $rawEmail = trim((string)($raw['email'] ?? ''));
            $l1 = strtoupper(trim((string)($raw['parent_department'] ?? '')));

            if ($isHrmMasterFormat && $rawEmail === '') {
                $recordSkip(
                    'missing_email',
                    'Chưa có Email công việc',
                    $rawJobTitle !== '' ? $rawJobTitle : '(Trống)'
                );
                continue;
            }

            if (directory_is_test_title($rawJobTitle, null)) {
                $recordSkip('test_account', 'Tài khoản test', $rawJobTitle !== '' ? $rawJobTitle : 'Nhân sự test');
                continue;
            }

            try {
                $l2Raw = ktv_roster_nullable_text($raw['child_department_1'] ?? null, 100);
                $l3Raw = ktv_roster_nullable_text($raw['child_department_2'] ?? null, 100);
                $l4Raw = ktv_roster_nullable_text($raw['child_department_3'] ?? null, 100);
            } catch (Throwable $exception) {
                $errors[] = [
                    'sheet' => $sheetName,
                    'row' => $rowNumber,
                    'message' => $exception->getMessage(),
                ];
                continue;
            }

            $l2 = strtoupper((string)$l2Raw);
            $l3 = strtoupper((string)$l3Raw);
            $l4 = strtoupper((string)$l4Raw);

            // Handle legacy files where Parent Department is empty / TIN / PNC / TINPNC
            if ($l1 === '' || in_array($l1, ['TIN', 'PNC', 'TINPNC'], true)) {
                if ($unitCache !== null) {
                    foreach ([$l4, $l3, $l2] as $cand) {
                        if ($cand !== '' && isset($unitCache[$cand])) {
                            $l1 = strtoupper((string)($unitCache[$cand]['region_code'] ?? ''));
                            break;
                        }
                    }
                }
            }

            $isSocScu = ($l1 === 'FTELSCU' && $l2 === 'SOC');
            $isTechRegion = isset(KTV_ROSTER_DASHBOARD_REGIONS[$l1]) || $isSocScu;
            $isFtelBu = str_starts_with($l1, 'FTELBU');
            $adminMatch = ktv_roster_map_admin_title($rawJobTitle, $rawName, $l1, $l2);

            $resolvedRole = 'KTV';
            $isReportableKtv = false;
            $resolvedUnitCode = null;
            $resolvedRegionCode = $l1;
            $resolvedBranchCode = null;
            $resolvedJobTitle = $rawJobTitle;
            $allowUnmappedUnit = false;
            $effectiveDashboardRegion = null;

            if ($isTechRegion) {
                $matchedUnit = null;
                if ($unitCache !== null) {
                    $allowedRegions = $isSocScu
                        ? RBAC_SOC_REGION_CODES
                        : (KTV_ROSTER_REGION_FAMILIES[$l1] ?? [$l1]);
                    foreach ([$l4, $l3, $l2] as $cand) {
                        if ($cand !== '' && isset($unitCache[$cand])) {
                            $candRegion = strtoupper(trim((string)($unitCache[$cand]['region_code'] ?? '')));
                            if (in_array($candRegion, $allowedRegions, true)) {
                                $matchedUnit = $unitCache[$cand];
                                break;
                            }
                        }
                    }
                } else {
                    $fallbackUnit = $l4 !== '' ? $l4 : ($l3 !== '' ? $l3 : $l2);
                    if ($fallbackUnit !== '') {
                        $matchedUnit = [
                            'unit_code' => $fallbackUnit,
                            'region_code' => $isSocScu ? 'SOC' : $l1,
                            'dashboard_group' => $isSocScu ? 'SOC' : (KTV_ROSTER_DASHBOARD_REGIONS[$l1] ?? $l1),
                        ];
                    }
                }

                // Special case: FTELSCU / SOC / SOCBGD (SOC Board of Directors)
                if ($matchedUnit === null && $isSocScu && $adminMatch !== null && ($l3 === 'SOCBGD' || $l3 === '' || $l3 === 'SOC')) {
                    $resolvedRole = 'ADMIN_BRANCH';
                    $isReportableKtv = false;
                    $resolvedBranchCode = 'SOC';
                    $resolvedJobTitle = $adminMatch['display_title'];
                    if ($firstSocUnit !== null) {
                        $resolvedUnitCode = strtoupper((string)($firstSocUnit['unit_code'] ?? ''));
                        $resolvedRegionCode = strtoupper((string)($firstSocUnit['region_code'] ?? 'SOC'));
                        $effectiveDashboardRegion = (string)($firstSocUnit['dashboard_group'] ?: $firstSocUnit['region_name'] ?: 'SOC');
                    } else {
                        $allowUnmappedUnit = true;
                        $resolvedUnitCode = $l3 !== '' ? $l3 : 'SOC';
                        $resolvedRegionCode = 'SOC';
                        $effectiveDashboardRegion = 'SOC';
                    }
                } elseif ($matchedUnit !== null) {
                    $resolvedUnitCode = strtoupper(trim((string)($matchedUnit['unit_code'] ?? '')));
                    $resolvedRegionCode = $isSocScu
                        ? strtoupper(trim((string)($matchedUnit['region_code'] ?? 'SOC')))
                        : $l1;
                    $isSocUnit = $isSocScu || in_array(strtoupper(trim((string)($matchedUnit['region_code'] ?? ''))), RBAC_SOC_REGION_CODES, true);
                    $resolvedBranchCode = directory_extract_branch_code_from_unit($resolvedUnitCode, $resolvedRegionCode);

                    if ($adminMatch !== null && $resolvedBranchCode !== '' && !in_array($resolvedBranchCode, DIRECTORY_EXCLUDED_BRANCH_CODES, true)) {
                        $resolvedRole = 'ADMIN_BRANCH';
                        $isReportableKtv = false;
                        $resolvedJobTitle = $adminMatch['display_title'];
                    } elseif (ktv_roster_is_reportable_ktv_title($rawJobTitle, $isSocUnit)) {
                        $resolvedRole = 'KTV';
                        $isReportableKtv = true;
                    } else {
                        if (!$isHrmMasterFormat) {
                            $classFallback = ktv_roster_classify_job_title($rawJobTitle, $rawName, $resolvedRegionCode, $resolvedUnitCode, $resolvedBranchCode);
                            $recordSkip(
                                (string)($classFallback['category'] ?? 'excluded_job_title'),
                                (string)($classFallback['label'] ?? 'Chức danh ngoài nhóm KTV & Admin CN'),
                                $rawJobTitle !== '' ? $rawJobTitle : '(Trống)'
                            );
                            continue;
                        }
                        $resolvedRole = 'KTV';
                        $isReportableKtv = false;
                    }
                } else {
                    if (!$isHrmMasterFormat) {
                        $missingUnit = $l4 !== '' ? $l4 : ($l3 !== '' ? $l3 : $l2);
                        $recordSkip(
                            'outside_org_unit',
                            'Đơn vị ngoài danh mục đào tạo (org_units)',
                            $l1 . ' / ' . ($missingUnit !== '' ? $missingUnit : '(Trống)')
                        );
                        continue;
                    }
                    $resolvedRole = 'KTV';
                    $isReportableKtv = false;
                    $allowUnmappedUnit = true;
                    $resolvedUnitCode = $l4 !== '' ? $l4 : ($l3 !== '' ? $l3 : ($l2 !== '' ? $l2 : $l1));
                    $resolvedRegionCode = $isSocScu ? 'SOC' : $l1;
                    $effectiveDashboardRegion = KTV_ROSTER_DASHBOARD_REGIONS[$resolvedRegionCode] ?? $resolvedRegionCode;
                }
            } elseif ($isFtelBu && $adminMatch !== null && $l2 !== '' && !in_array($l2, KTV_ROSTER_EXCLUDED_BU_BRANCH_CODES, true)) {
                $matchedUnits = [];
                if ($activeOrgUnits !== null) {
                    if (!array_key_exists($l2, $branchUnitsCache)) {
                        $branchUnitsCache[$l2] = directory_resolve_branch_units(
                            null,
                            $l2,
                            $activeOrgUnits
                        );
                    }
                    $matchedUnits = $branchUnitsCache[$l2];
                }
                if ($matchedUnits) {
                    $primaryUnit = ktv_roster_pick_primary_unit($matchedUnits, $l3, $l4);
                    $resolvedRole = 'ADMIN_BRANCH';
                    $isReportableKtv = false;
                    $resolvedBranchCode = $l2;
                    $resolvedJobTitle = $adminMatch['display_title'];
                    $resolvedUnitCode = strtoupper(trim((string)($primaryUnit['unit_code'] ?? '')));
                    $resolvedRegionCode = strtoupper(trim((string)($primaryUnit['region_code'] ?? '')));
                    $effectiveDashboardRegion = (string)($primaryUnit['dashboard_group'] ?: $primaryUnit['region_name'] ?: $resolvedRegionCode);
                } elseif (!$isHrmMasterFormat) {
                    $recordSkip('outside_region', 'Ngoài khối kỹ thuật (TIN/PNC/SOC)', $l1 . ' / ' . $l2);
                    continue;
                } else {
                    $resolvedRole = 'KTV';
                    $isReportableKtv = false;
                    $allowUnmappedUnit = true;
                    $resolvedUnitCode = $l4 !== '' ? $l4 : ($l3 !== '' ? $l3 : ($l2 !== '' ? $l2 : $l1));
                    $resolvedRegionCode = $l1;
                    $effectiveDashboardRegion = $l1;
                }
            } else {
                if (!$isHrmMasterFormat) {
                    $recordSkip(
                        'outside_region',
                        'Ngoài khối kỹ thuật (TIN/PNC/SOC)',
                        $l1 !== '' ? $l1 : '(Trống)'
                    );
                    continue;
                }
                $resolvedRole = 'KTV';
                $isReportableKtv = false;
                $allowUnmappedUnit = true;
                $resolvedUnitCode = $l4 !== '' ? $l4 : ($l3 !== '' ? $l3 : ($l2 !== '' ? $l2 : $l1));
                $resolvedRegionCode = $l1 !== '' ? $l1 : 'FTEL';
                $effectiveDashboardRegion = $resolvedRegionCode;
            }

            $raw['parent_department'] = $allowUnmappedUnit ? $resolvedRegionCode : ($isSocScu && $resolvedRegionCode === 'SOC' ? 'SOC' : $resolvedRegionCode);
            $raw['job_title'] = $resolvedJobTitle;
            if ($resolvedUnitCode !== null && $resolvedUnitCode !== '') {
                $raw['unit_code'] = $resolvedUnitCode;
            }

            try {
                if ($allowUnmappedUnit) {
                    $normalized = ktv_roster_normalize_hrm_row($raw, $rowNumber);
                    $normalized['region_code'] = $resolvedRegionCode;
                    $normalized['dashboard_region'] = $effectiveDashboardRegion ?? $resolvedRegionCode;
                } else {
                    $normalized = $normalizer($raw, $rowNumber, $uses1904Dates);
                    if ($effectiveDashboardRegion !== null) {
                        $normalized['dashboard_region'] = $effectiveDashboardRegion;
                    }
                }
                $normalized['source_sheet'] = $sheetName;
                $normalized['_has_class_code'] = $hasClassCodeColumn;
                $normalized['classified_role'] = $resolvedRole;
                $normalized['is_reportable_ktv'] = $isReportableKtv;
                $normalized['allow_unmapped_unit'] = $allowUnmappedUnit;
                if ($resolvedBranchCode !== null) {
                    $normalized['branch_code'] = $resolvedBranchCode;
                }
                $normalized['job_title'] = $resolvedJobTitle !== '' ? $resolvedJobTitle : null;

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

                $titleDisplay = $resolvedJobTitle !== '' ? $resolvedJobTitle : '(Chưa ghi chức danh)';
                if ($resolvedRole === 'ADMIN_BRANCH') {
                    $branchAdminRows++;
                    if (!isset($acceptedAdminTitles[$titleDisplay])) {
                        $acceptedAdminTitles[$titleDisplay] = ['title' => $titleDisplay, 'count' => 0];
                    }
                    $acceptedAdminTitles[$titleDisplay]['count']++;
                } elseif ($isReportableKtv) {
                    $ktvRows++;
                    if (!isset($acceptedKtvTitles[$titleDisplay])) {
                        $acceptedKtvTitles[$titleDisplay] = ['title' => $titleDisplay, 'count' => 0];
                    }
                    $acceptedKtvTitles[$titleDisplay]['count']++;
                } else {
                    $nonReportableFtelRows++;
                    $grpKey = ($l1 !== '' ? $l1 : '(Trống)') . ' · ' . ($rawJobTitle !== '' ? $rawJobTitle : '(Trống)');
                    if (!isset($acceptedNonReportableGroups[$grpKey])) {
                        $acceptedNonReportableGroups[$grpKey] = ['key' => $grpKey, 'label' => 'Khối ngoài / Không tính mẫu số', 'count' => 0];
                    }
                    $acceptedNonReportableGroups[$grpKey]['count']++;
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
        unset($sheetXml);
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
        'reportableKtvRows' => $ktvRows,
        'nonReportableFtelRows' => $nonReportableFtelRows,
        'branchAdminRows' => $branchAdminRows,
        'hasClassCodeColumn' => $hasClassCodeColumn,
        'isHrmMasterFormat' => $isHrmMasterFormat,
        'filterSummary' => [
            'scanned_rows' => $scannedRows,
            'kept_rows' => $keptRows,
            'skipped_rows' => $skippedRows,
            'ktv_rows' => $ktvRows,
            'reportable_ktv_rows' => $ktvRows,
            'non_reportable_ftel_rows' => $nonReportableFtelRows,
            'accepted_non_reportable_count' => $nonReportableFtelRows,
            'branch_admin_rows' => $branchAdminRows,
            'has_class_code_column' => $hasClassCodeColumn,
            'is_hrm_master_format' => $isHrmMasterFormat,
            'accepted_ktv_titles' => ktv_roster_sort_count_groups($acceptedKtvTitles),
            'accepted_admin_titles' => ktv_roster_sort_count_groups($acceptedAdminTitles),
            'non_reportable_groups' => array_slice(ktv_roster_sort_count_groups($acceptedNonReportableGroups), 0, 25),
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
        $nonReportableFtelRows = (int)($active['nonReportableFtelRows'] ?? 0);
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
            'reportableKtvRows' => $ktvRows,
            'reportable_ktv_rows' => $ktvRows,
            'nonReportableFtelRows' => $nonReportableFtelRows,
            'non_reportable_ftel_rows' => $nonReportableFtelRows,
            'branchAdminRows' => $branchAdminRows,
            'branch_admin_rows' => $branchAdminRows,
            'hasClassCodeColumn' => $hasClassCodeColumn,
            'has_class_code_column' => $hasClassCodeColumn,
            'isHrmMasterFormat' => (bool)($active['isHrmMasterFormat'] ?? false),
            'is_hrm_master_format' => (bool)($active['isHrmMasterFormat'] ?? false),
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
    if ($field === 'is_terminated' || $field === 'is_reportable_ktv') {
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

function ktv_roster_field_changes(
    array $existing,
    array $row,
    ?array $unit,
    ?string $targetRole = null,
    ?bool $isReportableKtv = null
): array {
    $desired = [
        'email' => $row['email'],
        'display_name' => $row['display_name'],
        'employee_id' => $row['employee_id'],
        'job_title' => $row['job_title'],
        'class_code' => $row['class_code'],
        'unit_id' => $unit['unit_id'] ?? null,
        'unit_code' => $unit['unit_code'] ?? ($row['unit_code'] ?? null),
        'unit_name' => $unit['unit_name'] ?? ($row['unit_name'] ?? null),
        'region_code' => $unit['region_code'] ?? ($row['region_code'] ?? null),
        'dashboard_region' => $unit !== null
            ? (string)($unit['dashboard_group'] ?: $unit['region_name'])
            : ($row['dashboard_region'] ?? null),
        'region_id' => $unit['region_id'] ?? null,
        'employee_source' => KTV_ROSTER_IMPORT_SOURCE,
    ];
    if ($targetRole !== null) {
        $desired['role'] = $targetRole;
    }
    if ($isReportableKtv !== null) {
        $desired['is_reportable_ktv'] = $isReportableKtv;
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

function ktv_roster_load_user_match_cache(
    PDO $pdo,
    array $rows,
    bool $forUpdate,
    bool $hasReportableKtv = false
): array {
    $cache = [
        'by_employee_id' => [],
        'by_email' => [],
    ];
    if (!$rows) {
        return $cache;
    }

    $reportableSelect = $hasReportableKtv ? ",\n               existing_user.is_reportable_ktv" : '';
    $baseSelect = <<<SQL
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
               existing_user.region_id{$reportableSelect}
          FROM users AS existing_user
        SQL;

    $seenUserIds = [];
    $indexUsers = static function (array $users) use (&$cache, &$seenUserIds): void {
        foreach ($users as $user) {
            $userId = (string)($user['user_id'] ?? '');
            if ($userId !== '' && isset($seenUserIds[$userId])) {
                continue;
            }
            if ($userId !== '') {
                $seenUserIds[$userId] = true;
            }
            $employeeId = trim((string)($user['employee_id'] ?? ''));
            $email = strtolower(trim((string)($user['email'] ?? '')));
            if ($employeeId !== '') {
                $cache['by_employee_id'][$employeeId][] = $user;
            }
            if ($email !== '') {
                $cache['by_email'][$email][] = $user;
            }
        }
    };

    // For large HR imports (>500 rows), a single scan of users avoids O(N*M)
    // correlated EXISTS subqueries across jsonb_to_recordset chunks.
    if (count($rows) > 500) {
        $sql = $baseSelect . ($forUpdate ? "\n         ORDER BY existing_user.user_id FOR UPDATE" : '');
        $stmt = $pdo->query($sql);
        $indexUsers($stmt ? $stmt->fetchAll() : []);
        return $cache;
    }

    $lookupRows = array_map(static fn(array $row): array => [
        'employee_id' => (string)$row['employee_id'],
        'email' => strtolower((string)$row['email']),
    ], $rows);
    $sql = <<<SQL
        WITH lookup AS (
            SELECT employee_id, email
              FROM jsonb_to_recordset(CAST(:roster_rows AS jsonb))
                   AS roster_row(employee_id text, email text)
        ),
        matched_ids AS (
            SELECT existing_user.user_id
              FROM users AS existing_user
              JOIN lookup ON existing_user.employee_id = lookup.employee_id
             WHERE NULLIF(lookup.employee_id, '') IS NOT NULL
            UNION
            SELECT existing_user.user_id
              FROM users AS existing_user
              JOIN lookup ON LOWER(existing_user.email) = lookup.email
             WHERE NULLIF(lookup.email, '') IS NOT NULL
        )
        {$baseSelect}
          JOIN matched_ids ON matched_ids.user_id = existing_user.user_id
        SQL;
    if ($forUpdate) {
        $sql .= "\n         ORDER BY existing_user.user_id FOR UPDATE OF existing_user";
    }
    $stmt = $pdo->prepare($sql);
    $stmt->execute([
        'roster_rows' => json_encode($lookupRows, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE),
    ]);
    $indexUsers($stmt->fetchAll());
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
    $hasReportableKtv = !empty(rbac_schema_flags($pdo)['has_is_reportable_ktv']);
    $userMatchCache = ktv_roster_load_user_match_cache(
        $pdo,
        $rows,
        !$dryRun,
        $hasReportableKtv
    );

    $rowsToInsert = [];
    $rowsToUpdate = [];
    $directorySyncEntries = [];
    $incomingKtvCount = 0;
    $incomingNonReportableCount = 0;
    $incomingAdminCount = 0;

    foreach ($rows as $row) {
        $activeEmployeeIds[$row['employee_id']] = true;
        $activeEmails[strtolower((string)$row['email'])] = true;

        try {
            $allowUnmappedUnit = !empty($row['allow_unmapped_unit']);
            $unit = null;
            if ($allowUnmappedUnit) {
                $row['unit_code'] = (string)($row['unit_code'] ?? '');
                $row['unit_name'] = (string)($row['unit_name'] ?? $row['unit_code']);
                $row['region_code'] = (string)($row['region_code'] ?? 'FTEL');
                $row['dashboard_region'] = (string)($row['dashboard_region'] ?? $row['region_code']);
                $row['branch'] = (string)($row['branch'] ?? $row['unit_name']);
                $regionId = null;
            } else {
                $unit = ktv_roster_resolve_unit($row, $unitCache);
                $regionId = (string)$unit['region_id'];
                $row['unit_code'] = (string)$unit['unit_code'];
                $row['unit_name'] = (string)$unit['unit_name'];
                $row['region_code'] = (string)$unit['region_code'];
                $row['dashboard_region'] = (string)($unit['dashboard_group'] ?: $unit['region_name']);
                $row['branch'] = (string)$unit['unit_name'];
            }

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
            if ($existing && !empty($existing['employee_id'])) {
                $existingEmpIdNorm = ltrim(trim((string)$existing['employee_id']), '0');
                $incomingEmpIdNorm = ltrim(trim((string)$row['employee_id']), '0');
                if ($existingEmpIdNorm !== $incomingEmpIdNorm) {
                    $result['errors'][] = [
                        'row' => $row['source_row'] ?? null,
                        'employee_id' => $row['employee_id'],
                        'email' => $row['email'],
                        'message' => 'Email already belongs to another Empl ID: ' . $existing['employee_id'],
                    ];
                    continue;
                }
            }

            if ($existing && array_key_exists('_has_class_code', $row) && $row['_has_class_code'] === false) {
                $row['class_code'] = $existing['class_code'] ?? null;
            }

            $branchCode = !empty($row['branch_code'])
                ? strtoupper(trim((string)$row['branch_code']))
                : directory_extract_branch_code_from_unit($row['unit_code'], $row['region_code']);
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
            $rowReportableKtv = array_key_exists('is_reportable_ktv', $row)
                ? (bool)$row['is_reportable_ktv']
                : ($desiredRole === 'KTV' && !$allowUnmappedUnit);

            if ($desiredRole === 'ADMIN_BRANCH') {
                $incomingAdminCount++;
            } elseif ($rowReportableKtv) {
                $incomingKtvCount++;
            } else {
                $incomingNonReportableCount++;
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

            // Rule 3B: Protect ALL existing privileged roles (SUPER_ADMIN, ADMIN, ADMIN_FTC)
            // completely untouched — never overwrite role, org unit, title, or employee_source.
            if ($existing && in_array($existingRole, DIRECTORY_PROTECTED_ROLES, true)) {
                $result['protected_privileged']++;
                $result['protectedPrivileged']++;
                $result['unchanged']++;
                if (count($result['changes']['protected_privileged']) < KTV_ROSTER_CHANGE_PREVIEW_CAP) {
                    $result['changes']['protected_privileged'][] = ktv_roster_change_with_fields($row, [
                        'role' => ['from' => $existingRole, 'to' => $existingRole . ' (giữ nguyên quyền đã có)'],
                    ]);
                }
                continue;
            }

            // Rule 3B: Preserve existing ADMIN_BRANCH accounts — never demote to KTV.
            if ($existing && $existingRole === 'ADMIN_BRANCH') {
                $targetRole = 'ADMIN_BRANCH';
                $targetReportableKtv = false;
                if ($desiredRole !== 'ADMIN_BRANCH') {
                    $result['protected_privileged']++;
                    $result['protectedPrivileged']++;
                    $result['unchanged']++;
                    if (count($result['changes']['protected_privileged']) < KTV_ROSTER_CHANGE_PREVIEW_CAP) {
                        $result['changes']['protected_privileged'][] = ktv_roster_change_with_fields($row, [
                            'role' => ['from' => 'ADMIN_BRANCH', 'to' => 'ADMIN_BRANCH (giữ nguyên quyền Admin CN)'],
                        ]);
                    }
                    continue;
                }
            } else {
                $targetRole = $desiredRole;
                $targetReportableKtv = ($targetRole === 'ADMIN_BRANCH') ? false : $rowReportableKtv;
                if ($targetRole === 'ADMIN_BRANCH' && (!$existing || $existingRole !== 'ADMIN_BRANCH')) {
                    $result['promoted_to_branch_admin']++;
                    $result['promotedToBranchAdmin']++;
                    if (count($result['changes']['promoted_to_branch_admin']) < KTV_ROSTER_CHANGE_PREVIEW_CAP) {
                        $result['changes']['promoted_to_branch_admin'][] = ktv_roster_change_with_fields($row, [
                            'role' => ['from' => $existingRole ?? 'Mới', 'to' => 'ADMIN_BRANCH'],
                            'branch' => ['from' => $existing['unit_code'] ?? null, 'to' => $branchCode],
                        ]);
                    }
                }
            }

            if ($targetRole === 'ADMIN_BRANCH' && $desiredRole === 'ADMIN_BRANCH') {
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
            }

            $parameters = [
                'email' => $row['email'],
                'display_name' => $row['display_name'],
                'role' => $targetRole,
                'employee_id' => $row['employee_id'],
                'job_title' => $row['job_title'],
                'class_code' => $row['class_code'],
                'unit_id' => $unit['unit_id'] ?? null,
                'unit_code' => $row['unit_code'],
                'unit_name' => $row['unit_name'],
                'region_code' => $row['region_code'],
                'dashboard_region' => $row['dashboard_region'],
                'region_id' => $regionId,
                'employee_source' => KTV_ROSTER_IMPORT_SOURCE,
                'employee_seed_batch' => $batch,
            ];
            if ($hasReportableKtv) {
                $parameters['is_reportable_ktv'] = $targetReportableKtv;
            }

            if (!$existing) {
                $result['inserted']++;
                if (count($result['changes']['inserted']) < KTV_ROSTER_CHANGE_PREVIEW_CAP) {
                    $result['changes']['inserted'][] = ktv_roster_compact_change($row);
                }
                if (!$dryRun) {
                    $rowsToInsert[] = $parameters;
                }
                continue;
            }

            $wasTerminated = ktv_roster_database_boolean($existing['is_terminated'] ?? false);
            $fieldChanges = ktv_roster_field_changes(
                $existing,
                $row,
                $unit,
                $targetRole,
                $hasReportableKtv ? $targetReportableKtv : null
            );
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
                if (count($result['changes']['reactivated']) < KTV_ROSTER_CHANGE_PREVIEW_CAP) {
                    $result['changes']['reactivated'][] = ktv_roster_change_with_fields($row, $fieldChanges);
                }
            } elseif ($fieldChanges) {
                $result['updated']++;
                if (count($result['changes']['updated']) < KTV_ROSTER_CHANGE_PREVIEW_CAP) {
                    $result['changes']['updated'][] = ktv_roster_change_with_fields($row, $fieldChanges);
                }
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
        // Rule 3B: Never deactivate existing ADMIN_BRANCH users automatically from HR roster sync.
        if ($managedRole === 'ADMIN_BRANCH') {
            continue;
        }
        $result['terminated']++;
        if (count($result['changes']['terminated']) < KTV_ROSTER_CHANGE_PREVIEW_CAP) {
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
        }
        if (!$dryRun) {
            $userIdsToTerminate[] = (string)$managed['user_id'];
        }
    }

    $canCommitWrites = !$dryRun
        && !$result['errors']
        && ($allowTermination || $result['terminated'] === 0);

    if ($canCommitWrites) {
        if ($rowsToInsert) {
            $insertSql = $hasReportableKtv
                ? <<<'SQL'
                INSERT INTO users (
                    email, display_name, role, iam_profile,
                    employee_id, job_title,
                    class_code, is_terminated, termination_date, termination_reason,
                    is_reportable_ktv,
                    unit_id, unit_code, unit_name, region_code, dashboard_region, region_id,
                    employee_source, employee_seed_batch, employee_synced_at,
                    created_at, updated_at
                )
                SELECT r.email, r.display_name, r.role, '{}'::jsonb,
                       r.employee_id, r.job_title,
                       r.class_code, FALSE, NULL, NULL,
                       COALESCE(r.is_reportable_ktv, TRUE),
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
                      is_reportable_ktv boolean,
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
                : <<<'SQL'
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
                SQL;
            $batchInsert = $pdo->prepare($insertSql);
            foreach (array_chunk($rowsToInsert, 500) as $chunk) {
                $batchInsert->execute([
                    'rows' => json_encode($chunk, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
                ]);
            }
        }

        if ($rowsToUpdate) {
            $updateSql = $hasReportableKtv
                ? <<<'SQL'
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
                       is_reportable_ktv = COALESCE(r.is_reportable_ktv, u.is_reportable_ktv),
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
                      is_reportable_ktv boolean,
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
                : <<<'SQL'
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
                SQL;
            $batchUpdate = $pdo->prepare($updateSql);
            foreach (array_chunk($rowsToUpdate, 500) as $chunk) {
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

    $result['reportable_ktv_rows'] = $incomingKtvCount;
    $result['reportableKtvRows'] = $incomingKtvCount;
    $result['non_reportable_ftel_rows'] = $incomingNonReportableCount;
    $result['nonReportableFtelRows'] = $incomingNonReportableCount;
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

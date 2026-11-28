import React, { useRef, useState } from 'react';
import { Download, FileSpreadsheet, FolderArchive, Upload } from 'lucide-react';
import { DatasetFormat, ExportMode } from '../../core';

export interface ExportSummaryCounts {
  newCount: number;
  skippedDuplicates: number;
  possibleDuplicatesInReview: number;
  updatedCount: number;
  totalCount: number;
  accountEditedNotesCount?: number;
}

interface ImportExportBarProps {
  datasetLoaded: boolean;
  datasetFormat: DatasetFormat;
  exportMode: ExportMode;
  onChangeExportFormat: (fmt: DatasetFormat) => void;
  onChangeExportMode: (mode: ExportMode) => void;
  onLoadDatasetFile: (file: File) => void;
  onImportStatementFile: (file: File, originOverride?: 'phonepe' | 'gpay') => void;
  onExport: () => void;
  onLoadEmptyWorkspace: () => void;
  exportSummary: ExportSummaryCounts;
}

export const ImportExportBar: React.FC<ImportExportBarProps> = ({
  datasetLoaded,
  datasetFormat,
  exportMode,
  onChangeExportFormat,
  onChangeExportMode,
  onLoadDatasetFile,
  onImportStatementFile,
  onExport,
  onLoadEmptyWorkspace,
  exportSummary,
}) => {
  const datasetInputRef = useRef<HTMLInputElement>(null);
  const stmtInputRef = useRef<HTMLInputElement>(null);
  const [dragDataset, setDragDataset] = useState(false);
  const [dragStmt, setDragStmt] = useState(false);
  const [originSelect, setOriginSelect] = useState<'auto' | 'phonepe' | 'gpay'>('auto');

  const handleDrop = (
    e: React.DragEvent,
    setDragging: (v: boolean) => void,
    cb: (f: File) => void
  ) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) cb(file);
  };

  return (
    <div className="io-grid">
      {/* Existing Dataset Dropzone */}
      <div
        className={`dropzone ${dragDataset ? 'dragging' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragDataset(true);
        }}
        onDragLeave={() => setDragDataset(false)}
        onDrop={(e) => handleDrop(e, setDragDataset, onLoadDatasetFile)}
      >
        <div className="dropzone-head">
          <span className="dropzone-title">1. Existing Dataset (.zip or .xlsx)</span>
          <span className="badge">{datasetLoaded ? datasetFormat.toUpperCase() : 'Not loaded'}</span>
        </div>
        <div className="dropzone-sub">
          Drop your Obsidian <code>Finance.zip</code> or <code>Finance.xlsx</code> here.
        </div>
        <div className="form-row">
          <input
            ref={datasetInputRef}
            data-testid="dataset-file-input"
            type="file"
            accept=".zip,.xlsx"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onLoadDatasetFile(file);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            className="btn"
            onClick={() => datasetInputRef.current?.click()}
          >
            <FolderArchive size={15} /> Load Zip / Excel
          </button>
          {!datasetLoaded && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={onLoadEmptyWorkspace}
            >
              Start Empty
            </button>
          )}
        </div>
      </div>

      {/* Statement Import Dropzone */}
      <div
        className={`dropzone ${dragStmt ? 'dragging' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragStmt(true);
        }}
        onDragLeave={() => setDragStmt(false)}
        onDrop={(e) =>
          handleDrop(e, setDragStmt, (f) =>
            onImportStatementFile(f, originSelect === 'auto' ? undefined : originSelect)
          )
        }
      >
        <div className="dropzone-head">
          <span className="dropzone-title">2. Import Statement (CSV / Excel)</span>
          <select
            aria-label="Statement source"
            value={originSelect}
            onChange={(e) => setOriginSelect(e.target.value as 'auto' | 'phonepe' | 'gpay')}
          >
            <option value="auto">Auto-detect</option>
            <option value="phonepe">PhonePe</option>
            <option value="gpay">GPay (stub)</option>
          </select>
        </div>
        <div className="dropzone-sub">
          Drop a PhonePe CSV or Excel statement to dedupe, categorize, and queue reviews.
        </div>
        <div className="form-row">
          <input
            ref={stmtInputRef}
            data-testid="statement-file-input"
            type="file"
            accept=".csv,.xlsx,.xls"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                onImportStatementFile(file, originSelect === 'auto' ? undefined : originSelect);
              }
              e.target.value = '';
            }}
          />
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => stmtInputRef.current?.click()}
          >
            <Upload size={15} /> Import Statement
          </button>
        </div>
      </div>

      {/* Export Box */}
      <div className="dropzone">
        <div className="dropzone-head">
          <span className="dropzone-title">3. Export Dataset</span>
          <span className="badge badge-ok">{exportSummary.totalCount} txns</span>
        </div>
        <div className="dropzone-sub" data-testid="export-summary">
          {exportSummary.newCount} new · {exportSummary.skippedDuplicates} skipped duplicates ·{' '}
          {exportSummary.possibleDuplicatesInReview} possible duplicates in review
          {exportSummary.updatedCount > 0 ? ` · ${exportSummary.updatedCount} updated` : ''}
          {(exportSummary.accountEditedNotesCount ?? 0) > 0 && (
            <div style={{ color: '#fcd34d', marginTop: 4 }} data-testid="account-edited-export-warning">
              {exportSummary.accountEditedNotesCount} existing notes changed by account edits, consider exporting everything
            </div>
          )}
        </div>
        <div className="form-row">
          <select
            aria-label="Export mode"
            data-testid="export-mode-select"
            value={exportMode}
            onChange={(e) => onChangeExportMode(e.target.value as ExportMode)}
          >
            <option value="new_only">New only (clean merge)</option>
            <option value="everything">Everything (full dataset)</option>
          </select>
          <select
            aria-label="Export format"
            data-testid="export-format-select"
            value={datasetFormat}
            onChange={(e) => onChangeExportFormat(e.target.value as DatasetFormat)}
          >
            <option value="zip">Zip (Obsidian md)</option>
            <option value="xlsx">Excel (.xlsx)</option>
          </select>
          <button
            type="button"
            className="btn btn-primary"
            data-testid="export-button"
            disabled={!datasetLoaded && exportSummary.totalCount === 0}
            onClick={onExport}
          >
            {datasetFormat === 'zip' ? <Download size={15} /> : <FileSpreadsheet size={15} />}
            Export
          </button>
        </div>
      </div>
    </div>
  );
};

export function GuideView() {
  return (
    <div className="w-full space-y-8">
      <div className="border-b border-[#232a36] pb-6">
        <h2 className="font-display text-2xl font-bold tracking-tight text-[#f0f4f8]">
          Save Conversion Workflow
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#9fb0c7]">
          SaveBridge converts unpacked Xbox cloud / Save Garage downloads directly in your browser. No files are uploaded to a server.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
        <section className="space-y-3">
          <h3 className="font-display text-base font-semibold text-[#f0f4f8]">
            01. Expected Save Garage input
          </h3>
          <p className="text-sm leading-relaxed text-[#8b96a7]">
            Drop your entire <span className="font-mono text-[#c6d0dd]">editable</span> folder or individual numbered slot folders. SaveBridge maps <span className="font-mono text-[#c6d0dd]">0000-...</span> to <span className="font-mono text-[#c6d0dd]">0</span> and <span className="font-mono text-[#c6d0dd]">0001-...</span> to <span className="font-mono text-[#c6d0dd]">1</span> without adding file extensions.
          </p>
          <pre className="rounded-md border border-[#232a36] bg-[#10141b] p-4 font-mono text-[11px] leading-relaxed text-[#c6d0dd] overflow-x-auto">{`editable/
├── 0000-Player/
│   ├── 0000-Save Game Data
│   └── 0001-Save Game Header
├── 0001-SARC0000/
│   ├── 0000-Save Game Data
│   └── 0001-Save Game Header
├── 0002-SARC0015/
└── 0003-SettingsProfileSettings/`}</pre>
        </section>

        <section className="space-y-3">
          <h3 className="font-display text-base font-semibold text-[#f0f4f8]">
            02. Target port save layout
          </h3>
          <p className="text-sm leading-relaxed text-[#8b96a7]">
            When you drop an existing reference save folder, SaveBridge matches each slot to its <span className="font-mono text-[#c6d0dd]">Name~hash</span> folder, selects the highest <span className="font-mono text-[#c6d0dd]">v#</span> container, and keeps existing <span className="font-mono text-[#c6d0dd]">blobs</span> and <span className="font-mono text-[#c6d0dd]">manifest</span> intact.
          </p>
          <pre className="rounded-md border border-[#232a36] bg-[#10141b] p-4 font-mono text-[11px] leading-relaxed text-[#c6d0dd] overflow-x-auto">{`Player~333dc56ddffd8ea0/
└── v12/
    ├── 0
    ├── 1
    ├── blobs
    └── manifest
SARC0000~f3a9b4e1a0576c96/
└── v12/
    └── ...`}</pre>
        </section>
      </div>

      <section className="space-y-4 border-t border-[#232a36] pt-6">
        <h3 className="font-display text-base font-semibold text-[#f0f4f8]">
          03. Safe manifest &amp; blob defaults
        </h3>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3 text-sm text-[#8b96a7]">
          <div>
            <h4 className="font-medium text-[#e6edf3]">Binary reference manifests</h4>
            <p className="mt-1.5 leading-relaxed">
              Copied byte-for-byte so nothing is corrupted. The Inspector scans for uint32 values matching old <span className="font-mono text-[#c6d0dd]">0</span> / <span className="font-mono text-[#c6d0dd]">1</span> sizes strictly read-only.
            </p>
          </div>
          <div>
            <h4 className="font-medium text-[#e6edf3]">JSON reference manifests</h4>
            <p className="mt-1.5 leading-relaxed">
              Preserved by default. If entry <span className="font-mono text-[#c6d0dd]">0</span> and <span className="font-mono text-[#c6d0dd]">1</span> size or hash keys are found, you can toggle Sync to preview and apply updates safely.
            </p>
          </div>
          <div>
            <h4 className="font-medium text-[#e6edf3]">Copying exported files</h4>
            <p className="mt-1.5 leading-relaxed">
              Back up your existing port save directory first. Extract the downloaded <span className="font-mono text-[#c6d0dd]">.zip</span> and copy the <span className="font-mono text-[#c6d0dd]">Name~hash</span> folders over your save root, replacing <span className="font-mono text-[#c6d0dd]">0</span> and <span className="font-mono text-[#c6d0dd]">1</span>.
            </p>
          </div>
        </div>
      </section>

      <section className="space-y-3 border-t border-[#232a36] pt-6">
        <h3 className="font-display text-base font-semibold text-[#f0f4f8]">
          04. Reverse mode (Port → Save Garage)
        </h3>
        <p className="max-w-3xl text-sm leading-relaxed text-[#8b96a7]">
          Switch the mode toggle at the top to <span className="font-medium text-[#e6edf3]">Port → Save Garage</span> to unpack an existing port save root or individual <span className="font-mono text-[#c6d0dd]">Name~hash</span> containers back into Save Garage format. SaveBridge selects the highest <span className="font-mono text-[#c6d0dd]">v#</span> subfolder, strips <span className="font-mono text-[#c6d0dd]">~hash</span> and <span className="font-mono text-[#c6d0dd]">v#</span>, renames <span className="font-mono text-[#c6d0dd]">0</span> to <span className="font-mono text-[#c6d0dd]">0000-Save Game Data</span> and <span className="font-mono text-[#c6d0dd]">1</span> to <span className="font-mono text-[#c6d0dd]">0001-Save Game Header</span>, and omits <span className="font-mono text-[#c6d0dd]">manifest</span> and <span className="font-mono text-[#c6d0dd]">blobs</span> from the exported <span className="font-mono text-[#c6d0dd]">editable/</span> archive while keeping them viewable in the Inspector.
        </p>
      </section>
    </div>
  );
}

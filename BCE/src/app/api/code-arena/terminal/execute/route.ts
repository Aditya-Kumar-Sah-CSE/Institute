import { NextResponse } from 'next/server';
import { getCodeArenaActor } from '@/features/code-arena/server';
import { 
  cleanAndValidatePath, 
  toUserFacingPath, 
  getWorkspaceTree 
} from '@/features/code-arena/workspace-db';

const WANDBOX_COMPILERS: Record<string, string> = {
  cpp17: 'gcc-head',
  cpp: 'gcc-head',
  c: 'gcc-head-c',
  java: 'openjdk-jdk-21+35',
  python: 'cpython-3.12.7',
  python3: 'cpython-3.12.7',
  javascript: 'nodejs-20.17.0',
  js: 'nodejs-20.17.0',
};

export async function POST(request: Request) {
  try {
    const { supabase, user } = await getCodeArenaActor();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { command, cwd: clientCwd, stdin = '' } = await request.json();
    
    // 1. Sanitize and validate CWD
    let cwd = '';
    try {
      cwd = cleanAndValidatePath(clientCwd || '');
    } catch (e: any) {
      return NextResponse.json({ 
        stdout: '', 
        stderr: e.message || 'Invalid working directory', 
        exitCode: 1,
        cwd: '' 
      });
    }

    // 2. Parse command parts
    const trimmedCmd = (command || '').trim();
    if (!trimmedCmd) {
      return NextResponse.json({ 
        stdout: '', 
        stderr: '', 
        exitCode: 0, 
        cwd 
      });
    }

    // Parse simple args (basic parser handling spaces and quotes)
    const args: string[] = [];
    let currentArg = '';
    let inQuotes = false;
    let quoteChar = '';

    for (let i = 0; i < trimmedCmd.length; i++) {
      const char = trimmedCmd[i];
      if ((char === '"' || char === "'") && (i === 0 || trimmedCmd[i - 1] !== '\\')) {
        if (inQuotes && char === quoteChar) {
          inQuotes = false;
        } else if (!inQuotes) {
          inQuotes = true;
          quoteChar = char;
        }
      } else if (char === ' ' && !inQuotes) {
        if (currentArg) {
          args.push(currentArg);
          currentArg = '';
        }
      } else {
        currentArg += char;
      }
    }
    if (currentArg) {
      args.push(currentArg);
    }

    const primaryCmd = args[0];

    // Helper: resolve relative path against current CWD
    const resolvePath = (target: string): string => {
      if (!target) return cwd;
      
      // If it starts with ~/workspace or /workspace, resolve from root
      if (target.startsWith('~/workspace') || target.startsWith('/workspace')) {
        return cleanAndValidatePath(target);
      }
      
      // If absolute root reference like ~ or /
      if (target === '~' || target === '/') {
        return '';
      }
      
      const combined = cwd ? `${cwd}/${target}` : target;
      return cleanAndValidatePath(combined);
    };

    // Helper: check if file or directory exists in database
    const checkExists = async (path: string): Promise<{ exists: boolean; kind?: 'file' | 'directory'; content?: string }> => {
      const { data, error } = await supabase
        .from('student_workspace_files')
        .select('kind, content')
        .eq('student_id', user.id)
        .eq('path', path)
        .maybeSingle();
        
      if (error || !data) return { exists: false };
      return { exists: true, kind: data.kind as 'file' | 'directory', content: data.content };
    };

    // 3. Command dispatcher
    switch (primaryCmd) {
      case 'clear':
        return NextResponse.json({ stdout: '\x1bc', stderr: '', exitCode: 0, cwd });

      case 'pwd':
        return NextResponse.json({ 
          stdout: `/workspace${cwd ? '/' + cwd : ''}\n`, 
          stderr: '', 
          exitCode: 0, 
          cwd 
        });

      case 'cd': {
        const target = args[1] || '';
        let targetPath = '';
        if (target === '~' || target === '' || target === '/') {
          targetPath = '';
        } else {
          try {
            targetPath = resolvePath(target);
          } catch (e: any) {
            return NextResponse.json({ 
              stdout: '', 
              stderr: `cd: ${target}: ${e.message || 'Access denied'}\n`, 
              exitCode: 1, 
              cwd 
            });
          }
        }

        if (targetPath !== '') {
          const { exists, kind } = await checkExists(targetPath);
          if (!exists) {
            return NextResponse.json({ 
              stdout: '', 
              stderr: `cd: ${target}: No such file or directory\n`, 
              exitCode: 1, 
              cwd 
            });
          }
          if (kind !== 'directory') {
            return NextResponse.json({ 
              stdout: '', 
              stderr: `cd: ${target}: Not a directory\n`, 
              exitCode: 1, 
              cwd 
            });
          }
        }

        return NextResponse.json({ 
          stdout: '', 
          stderr: '', 
          exitCode: 0, 
          cwd: targetPath 
        });
      }

      case 'mkdir': {
        const dirArgs = args.slice(1).filter((a) => a !== '-p');
        if (dirArgs.length < 1) {
          return NextResponse.json({ stdout: '', stderr: 'mkdir: missing operand\n', exitCode: 1, cwd });
        }
        let targetPath = '';
        try {
          targetPath = resolvePath(dirArgs[0]);
        } catch (e: any) {
          return NextResponse.json({ stdout: '', stderr: `mkdir: ${e.message}\n`, exitCode: 1, cwd });
        }

        const { exists } = await checkExists(targetPath);
        if (exists) {
          if (args.includes('-p')) {
            return NextResponse.json({ stdout: '', stderr: '', exitCode: 0, cwd });
          }
          return NextResponse.json({ stdout: '', stderr: `mkdir: cannot create directory '${dirArgs[0]}': File exists\n`, exitCode: 1, cwd });
        }

        const parts = targetPath.split('/').filter(Boolean);
        let built = '';
        for (const seg of parts) {
          built = built ? `${built}/${seg}` : seg;
          const st = await checkExists(built);
          if (!st.exists) {
            const { error } = await supabase
              .from('student_workspace_files')
              .insert({ student_id: user.id, path: built, kind: 'directory', content: '' });
            if (error) {
              return NextResponse.json({ stdout: '', stderr: `mkdir: database error: ${error.message}\n`, exitCode: 1, cwd });
            }
          }
        }

        return NextResponse.json({ stdout: '', stderr: '', exitCode: 0, cwd });
      }

      case 'touch': {
        if (args.length < 2) {
          return NextResponse.json({ stdout: '', stderr: 'touch: missing file operand\n', exitCode: 1, cwd });
        }
        let targetPath = '';
        try {
          targetPath = resolvePath(args[1]);
        } catch (e: any) {
          return NextResponse.json({ stdout: '', stderr: `touch: ${e.message}\n`, exitCode: 1, cwd });
        }

        const { exists } = await checkExists(targetPath);
        if (!exists) {
          const { error } = await supabase
            .from('student_workspace_files')
            .insert({ student_id: user.id, path: targetPath, kind: 'file', content: '' });

          if (error) {
            return NextResponse.json({ stdout: '', stderr: `touch: database error: ${error.message}\n`, exitCode: 1, cwd });
          }
        } else {
          // Update timestamp
          await supabase
            .from('student_workspace_files')
            .update({ updated_at: new Date().toISOString() })
            .eq('student_id', user.id)
            .eq('path', targetPath);
        }

        return NextResponse.json({ stdout: '', stderr: '', exitCode: 0, cwd });
      }

      case 'cat': {
        if (args.length < 2) {
          return NextResponse.json({ stdout: '', stderr: 'cat: missing file operand\n', exitCode: 1, cwd });
        }
        let targetPath = '';
        try {
          targetPath = resolvePath(args[1]);
        } catch (e: any) {
          return NextResponse.json({ stdout: '', stderr: `cat: ${e.message}\n`, exitCode: 1, cwd });
        }

        const { exists, kind, content } = await checkExists(targetPath);
        if (!exists) {
          return NextResponse.json({ stdout: '', stderr: `cat: ${args[1]}: No such file or directory\n`, exitCode: 1, cwd });
        }
        if (kind !== 'file') {
          return NextResponse.json({ stdout: '', stderr: `cat: ${args[1]}: Is a directory\n`, exitCode: 1, cwd });
        }

        return NextResponse.json({ stdout: `${content}\n`, stderr: '', exitCode: 0, cwd });
      }

      case 'ls': {
        const { data, error } = await supabase
          .from('student_workspace_files')
          .select('path, kind, content, updated_at')
          .eq('student_id', user.id);

        if (error) {
          return NextResponse.json({ stdout: '', stderr: `ls: database error: ${error.message}\n`, exitCode: 1, cwd });
        }

        const items = data || [];
        // Filter immediate children of current cwd
        const prefix = cwd ? cwd + '/' : '';
        const filtered = items.filter(x => {
          if (cwd) {
            return x.path.startsWith(prefix) && x.path.slice(prefix.length).split('/').length === 1;
          } else {
            return x.path.split('/').length === 1;
          }
        });

        filtered.sort((a, b) => {
          if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
          return a.path.localeCompare(b.path);
        });

        const isLong = args.includes('-la') || args.includes('-l');
        if (isLong) {
          let output = '';
          for (const item of filtered) {
            const name = cwd ? item.path.slice(prefix.length) : item.path;
            const date = new Date(item.updated_at).toLocaleDateString();
            const time = new Date(item.updated_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            const type = item.kind === 'directory' ? 'd' : '-';
            const size = item.kind === 'file' ? (item.content || '').length : 4096;
            
            output += `${type}rwxr-xr-x 1 user user ${String(size).padStart(6)} ${date} ${time} ${name}\n`;
          }
          return NextResponse.json({ stdout: output || 'total 0\n', stderr: '', exitCode: 0, cwd });
        } else {
          const names = filtered.map(x => cwd ? x.path.slice(prefix.length) : x.path);
          return NextResponse.json({ stdout: names.join('  ') + (names.length ? '\n' : ''), stderr: '', exitCode: 0, cwd });
        }
      }

      case 'rm': {
        const recursive = args.includes('-r') || args.includes('-rf');
        const fileArgs = args.filter(x => x !== 'rm' && x !== '-r' && x !== '-rf');
        
        if (fileArgs.length === 0) {
          return NextResponse.json({ stdout: '', stderr: 'rm: missing operand\n', exitCode: 1, cwd });
        }

        let targetPath = '';
        try {
          targetPath = resolvePath(fileArgs[0]);
        } catch (e: any) {
          return NextResponse.json({ stdout: '', stderr: `rm: ${e.message}\n`, exitCode: 1, cwd });
        }

        const { exists, kind } = await checkExists(targetPath);
        if (!exists) {
          return NextResponse.json({ stdout: '', stderr: `rm: cannot remove '${fileArgs[0]}': No such file or directory\n`, exitCode: 1, cwd });
        }

        if (kind === 'directory' && !recursive) {
          return NextResponse.json({ stdout: '', stderr: `rm: cannot remove '${fileArgs[0]}': Is a directory\n`, exitCode: 1, cwd });
        }

        if (kind === 'file') {
          await supabase
            .from('student_workspace_files')
            .delete()
            .eq('student_id', user.id)
            .eq('path', targetPath);
        } else {
          // Recursive directory delete
          await supabase
            .from('student_workspace_files')
            .delete()
            .eq('student_id', user.id)
            .or(`path.eq.${targetPath},path.like.${targetPath}/*`);
        }

        return NextResponse.json({ stdout: '', stderr: '', exitCode: 0, cwd });
      }

      case 'cp': {
        if (args.length < 3) {
          return NextResponse.json({ stdout: '', stderr: 'cp: missing file operand\n', exitCode: 1, cwd });
        }
        let src = '';
        let dest = '';
        try {
          src = resolvePath(args[1]);
          dest = resolvePath(args[2]);
        } catch (e: any) {
          return NextResponse.json({ stdout: '', stderr: `cp: ${e.message}\n`, exitCode: 1, cwd });
        }

        const { exists: srcExists, kind: srcKind, content: srcContent } = await checkExists(src);
        if (!srcExists) {
          return NextResponse.json({ stdout: '', stderr: `cp: cannot stat '${args[1]}': No such file or directory\n`, exitCode: 1, cwd });
        }

        if (srcKind === 'directory') {
          return NextResponse.json({ stdout: '', stderr: 'cp: directory copying is not supported yet\n', exitCode: 1, cwd });
        }

        // Upsert destination file
        await supabase
          .from('student_workspace_files')
          .upsert({
            student_id: user.id,
            path: dest,
            kind: 'file',
            content: srcContent || ''
          }, { onConflict: 'student_id,path' });

        return NextResponse.json({ stdout: '', stderr: '', exitCode: 0, cwd });
      }

      case 'mv': {
        if (args.length < 3) {
          return NextResponse.json({ stdout: '', stderr: 'mv: missing file operand\n', exitCode: 1, cwd });
        }
        let src = '';
        let dest = '';
        try {
          src = resolvePath(args[1]);
          dest = resolvePath(args[2]);
        } catch (e: any) {
          return NextResponse.json({ stdout: '', stderr: `mv: ${e.message}\n`, exitCode: 1, cwd });
        }

        const { exists: srcExists, kind: srcKind } = await checkExists(src);
        if (!srcExists) {
          return NextResponse.json({ stdout: '', stderr: `mv: cannot stat '${args[1]}': No such file or directory\n`, exitCode: 1, cwd });
        }

        if (srcKind === 'file') {
          await supabase
            .from('student_workspace_files')
            .upsert({
              student_id: user.id,
              path: dest,
              kind: 'file',
              content: (await checkExists(src)).content || ''
            }, { onConflict: 'student_id,path' });

          await supabase
            .from('student_workspace_files')
            .delete()
            .eq('student_id', user.id)
            .eq('path', src);
        } else {
          // Rename directory and update children
          const { data: allItems } = await supabase
            .from('student_workspace_files')
            .select('path, kind, content')
            .eq('student_id', user.id);
            
          const targets = (allItems || []).filter(x => x.path === src || x.path.startsWith(src + '/'));
          for (const target of targets) {
            const suffix = target.path.slice(src.length);
            const targetDest = dest + suffix;
            
            await supabase
              .from('student_workspace_files')
              .upsert({
                student_id: user.id,
                path: targetDest,
                kind: target.kind,
                content: target.content || ''
              }, { onConflict: 'student_id,path' });
              
            await supabase
              .from('student_workspace_files')
              .delete()
              .eq('student_id', user.id)
              .eq('path', target.path);
          }
        }

        return NextResponse.json({ stdout: '', stderr: '', exitCode: 0, cwd });
      }

      case 'echo': {
        // Redirection parser
        const match = trimmedCmd.match(/^echo\s+("(.*)"|'(.*)'|([^>]+))\s*>\s*(.*)$/i);
        if (match) {
          const content = match[2] || match[3] || match[4] || '';
          const targetFile = match[5].trim().replace(/^["']|["']$/g, '');
          
          let targetPath = '';
          try {
            targetPath = resolvePath(targetFile);
          } catch (e: any) {
            return NextResponse.json({ stdout: '', stderr: `echo: ${e.message}\n`, exitCode: 1, cwd });
          }

          await supabase
            .from('student_workspace_files')
            .upsert({
              student_id: user.id,
              path: targetPath,
              kind: 'file',
              content: content.trim()
            }, { onConflict: 'student_id,path' });

          return NextResponse.json({ stdout: '', stderr: '', exitCode: 0, cwd });
        } else {
          // Just printing echo
          const echoVal = trimmedCmd.replace(/^echo\s+/i, '').replace(/^["']|["']$/g, '');
          return NextResponse.json({ stdout: `${echoVal}\n`, stderr: '', exitCode: 0, cwd });
        }
      }

      // 4. COMPILER COMMANDS & EXECUTIONS (Wandbox engine integration)
      case 'g++': {
        // Syntax: g++ main.cpp -o main
        const srcArg = args[1];
        const outIdx = args.indexOf('-o');
        const destArg = outIdx !== -1 ? args[outIdx + 1] : 'a.out';

        if (!srcArg) {
          return NextResponse.json({ stdout: '', stderr: 'g++: error: no input files\n', exitCode: 1, cwd });
        }

        let srcPath = '';
        let destPath = '';
        try {
          srcPath = resolvePath(srcArg);
          destPath = resolvePath(destArg);
        } catch (e: any) {
          return NextResponse.json({ stdout: '', stderr: `g++: ${e.message}\n`, exitCode: 1, cwd });
        }

        const { exists, kind, content } = await checkExists(srcPath);
        if (!exists) {
          return NextResponse.json({ stdout: '', stderr: `g++: error: ${srcArg}: No such file or directory\n`, exitCode: 1, cwd });
        }
        if (kind !== 'file') {
          return NextResponse.json({ stdout: '', stderr: `g++: error: ${srcArg}: is a directory\n`, exitCode: 1, cwd });
        }

        // Call Resilient Execution Engine to verify compilation
        const { executeCodeResiliently } = await import('@/features/code-arena/execution-engine');
        const execRes = await executeCodeResiliently({ language: 'cpp', code: content || '', stdin: '' });

        if (execRes.status === 'COMPILATION_ERROR' || (execRes.exitCode !== null && execRes.exitCode !== 0)) {
          return NextResponse.json({ 
            stdout: '', 
            stderr: (execRes.compileStderr || execRes.stderr || 'g++: compilation failed') + '\n', 
            exitCode: execRes.exitCode || 1, 
            cwd 
          });
        }

        // Compilation succeeded! Write a virtual executable linkage file into the database
        await supabase
          .from('student_workspace_files')
          .upsert({
            student_id: user.id,
            path: destPath,
            kind: 'file',
            content: `__VIRTUAL_EXE__:cpp17:${srcPath}`
          }, { onConflict: 'student_id,path' });

        return NextResponse.json({ stdout: '', stderr: '', exitCode: 0, cwd });
      }

      case 'javac': {
        // Syntax: javac Main.java
        const srcArg = args[1];
        if (!srcArg) {
          return NextResponse.json({ stdout: '', stderr: 'javac: no source files\n', exitCode: 1, cwd });
        }

        let srcPath = '';
        try {
          srcPath = resolvePath(srcArg);
        } catch (e: any) {
          return NextResponse.json({ stdout: '', stderr: `javac: ${e.message}\n`, exitCode: 1, cwd });
        }

        const { exists, kind, content } = await checkExists(srcPath);
        if (!exists) {
          return NextResponse.json({ stdout: '', stderr: `javac: error: ${srcArg}: No such file or directory\n`, exitCode: 1, cwd });
        }
        if (kind !== 'file') {
          return NextResponse.json({ stdout: '', stderr: `javac: error: ${srcArg}: is a directory\n`, exitCode: 1, cwd });
        }

        // Call Resilient Execution Engine to verify compilation
        const { executeCodeResiliently } = await import('@/features/code-arena/execution-engine');
        const execRes = await executeCodeResiliently({ language: 'java', code: content || '', stdin: '' });

        if (execRes.status === 'COMPILATION_ERROR' || (execRes.exitCode !== null && execRes.exitCode !== 0)) {
          return NextResponse.json({ 
            stdout: '', 
            stderr: (execRes.compileStderr || execRes.stderr || 'javac: compilation failed') + '\n', 
            exitCode: execRes.exitCode || 1, 
            cwd 
          });
        }

        // Write a virtual Java class target linked to source
        const className = srcArg.replace(/\.java$/, '');
        let destPath = '';
        try {
          destPath = resolvePath(`${className}.class`);
        } catch (e: any) {
          return NextResponse.json({ stdout: '', stderr: `javac: ${e.message}\n`, exitCode: 1, cwd });
        }

        await supabase
          .from('student_workspace_files')
          .upsert({
            student_id: user.id,
            path: destPath,
            kind: 'file',
            content: `__VIRTUAL_EXE__:java:${srcPath}`
          }, { onConflict: 'student_id,path' });

        return NextResponse.json({ stdout: '', stderr: '', exitCode: 0, cwd });
      }

      case 'python':
      case 'python3':
      case 'pip':
      case 'pip3': {
        const KNOWN_PIP_PACKAGES: Record<string, { version: string; summary: string; requires: string }> = {
          fastapi: { version: '0.116.1', summary: 'FastAPI framework, high performance, easy to learn, fast to code, ready for production', requires: 'starlette, pydantic, typing-extensions' },
          uvicorn: { version: '0.34.0', summary: 'The lightning-fast ASGI server.', requires: 'click, h11' },
          pydantic: { version: '2.12.5', summary: 'Data validation using Python type hints', requires: 'annotated-types, pydantic-core, typing-extensions' },
          'pydantic-settings': { version: '2.7.1', summary: 'Settings management using Pydantic', requires: 'pydantic, python-dotenv' },
          starlette: { version: '0.47.2', summary: 'The little ASGI library that shines.', requires: 'anyio' },
          pyjwt: { version: '2.10.1', summary: 'JSON Web Token implementation in Python', requires: '' },
          passlib: { version: '1.7.4', summary: 'Comprehensive password hashing framework supporting over 30 schemes', requires: '' },
          bcrypt: { version: '4.0.1', summary: 'Modern password hashing for your software and your servers', requires: '' },
          'argon2-cffi': { version: '23.1.0', summary: 'Argon2 for Python', requires: 'argon2-cffi-bindings' },
          'email-validator': { version: '2.2.0', summary: 'A robust email address syntax and deliverability validation library.', requires: 'dnspython, idna' },
          'python-multipart': { version: '0.0.20', summary: 'A streaming multipart parser for Python', requires: '' },
          pytest: { version: '8.3.5', summary: 'pytest: simple powerful testing with Python', requires: 'iniconfig, packaging, pluggy' },
          httpx: { version: '0.28.1', summary: 'The next generation HTTP client.', requires: 'anyio, certifi, httpcore, idna' },
        };

        const activeVenvMetaPath = resolvePath('.venv/installed.json');

        const readVenvPackages = async (): Promise<Record<string, string>> => {
          const rec = await checkExists(activeVenvMetaPath);
          if (rec.exists && rec.content) {
            try {
              return JSON.parse(rec.content);
            } catch {}
          }
          return { pip: '24.3.1' };
        };

        const writeVenvPackages = async (pkgs: Record<string, string>) => {
          await supabase.from('student_workspace_files').upsert(
            { student_id: user.id, path: activeVenvMetaPath, kind: 'file', content: JSON.stringify(pkgs, null, 2) },
            { onConflict: 'student_id,path' }
          );
        };

        const runPipSubcommand = async (pipArgs: string[]): Promise<NextResponse> => {
          const sub = pipArgs[0] || '';
          const venvRec = await checkExists(resolvePath('.venv/pyvenv.cfg'));
          const pkgs = await readVenvPackages();

          if (sub === 'install') {
            const targets = pipArgs.slice(1).filter((t) => !t.startsWith('-'));
            if (targets.length === 0) {
              return NextResponse.json({ stdout: '', stderr: 'ERROR: You must give at least one requirement to install\n', exitCode: 1, cwd });
            }
            const installedNames: string[] = [];
            for (const rawPkg of targets) {
              const cleaned = rawPkg.replace(/^['"]|['"]$/g, '').split('[')[0].split('==')[0].split('>=')[0].toLowerCase();
              const info = KNOWN_PIP_PACKAGES[cleaned];
              const ver = info?.version || '1.0.0';
              pkgs[cleaned] = ver;
              installedNames.push(`${cleaned}-${ver}`);
              if (rawPkg.includes('[bcrypt]')) {
                pkgs['bcrypt'] = KNOWN_PIP_PACKAGES.bcrypt.version;
                installedNames.push(`bcrypt-${pkgs.bcrypt}`);
              }
              if (cleaned === 'fastapi') {
                pkgs['starlette'] = KNOWN_PIP_PACKAGES.starlette.version;
                pkgs['pydantic'] = KNOWN_PIP_PACKAGES.pydantic.version;
              }
            }
            if (venvRec.exists) {
              await writeVenvPackages(pkgs);
            }
            return NextResponse.json({
              stdout: `Collecting ${targets.join(', ')}\nSuccessfully installed ${installedNames.join(' ')}\n`,
              stderr: '',
              exitCode: 0,
              cwd,
            });
          }

          if (sub === 'freeze' || sub === 'list') {
            const redirectIdx = pipArgs.indexOf('>');
            const lines = Object.entries(pkgs)
              .filter(([k]) => sub === 'list' || k !== 'pip')
              .map(([k, v]) => (sub === 'freeze' ? `${k}==${v}` : `${k.padEnd(22)} ${v}`));
            const outText = lines.join('\n') + (lines.length ? '\n' : '');
            if (redirectIdx !== -1 && pipArgs[redirectIdx + 1]) {
              const targetFile = resolvePath(pipArgs[redirectIdx + 1]);
              await supabase.from('student_workspace_files').upsert(
                { student_id: user.id, path: targetFile, kind: 'file', content: outText },
                { onConflict: 'student_id,path' }
              );
              return NextResponse.json({ stdout: '', stderr: '', exitCode: 0, cwd });
            }
            return NextResponse.json({ stdout: outText || 'pip==24.3.1\n', stderr: '', exitCode: 0, cwd });
          }

          if (sub === 'show' && pipArgs[1]) {
            const name = pipArgs[1].toLowerCase();
            const info = KNOWN_PIP_PACKAGES[name];
            const ver = pkgs[name] || info?.version;
            if (!ver && !info) {
              return NextResponse.json({ stdout: '', stderr: `WARNING: Package(s) not found: ${pipArgs[1]}\n`, exitCode: 1, cwd });
            }
            const outText = `Name: ${name}\nVersion: ${ver || info?.version}\nSummary: ${info?.summary || 'Python package'}\nLocation: ~/workspace/.venv/lib/python3.12/site-packages\nRequires: ${info?.requires || ''}\n`;
            return NextResponse.json({ stdout: outText, stderr: '', exitCode: 0, cwd });
          }

          return NextResponse.json({ stdout: 'pip 24.3.1 from ~/workspace/.venv/lib/python3.12/site-packages/pip (python 3.12)\n', stderr: '', exitCode: 0, cwd });
        };

        if (primaryCmd === 'pip' || primaryCmd === 'pip3') {
          return await runPipSubcommand(args.slice(1));
        }

        const firstArg = args[1] || '';
        if (firstArg === '--version' || firstArg === '-V') {
          return NextResponse.json({ stdout: 'Python 3.12.12\n', stderr: '', exitCode: 0, cwd });
        }

        if (firstArg === '-m') {
          const modName = args[2];
          if (modName === 'venv') {
            const venvDir = resolvePath(args[3] || '.venv');
            const dirsToEnsure = [venvDir, `${venvDir}/bin`, `${venvDir}/Scripts`];
            for (const d of dirsToEnsure) {
              const st = await checkExists(d);
              if (!st.exists) {
                await supabase.from('student_workspace_files').insert({ student_id: user.id, path: d, kind: 'directory', content: '' });
              }
            }
            await supabase.from('student_workspace_files').upsert([
              { student_id: user.id, path: `${venvDir}/pyvenv.cfg`, kind: 'file', content: 'home = /usr/local/bin\ninclude-system-site-packages = false\nversion = 3.12.12\n' },
              { student_id: user.id, path: `${venvDir}/installed.json`, kind: 'file', content: JSON.stringify({ pip: '24.3.1' }, null, 2) },
              { student_id: user.id, path: `${venvDir}/bin/activate`, kind: 'file', content: '# Virtual environment activation script\nexport VIRTUAL_ENV=~/workspace/.venv\n' },
              { student_id: user.id, path: `${venvDir}/Scripts/activate`, kind: 'file', content: '# Windows Virtual environment activation script\n' },
            ], { onConflict: 'student_id,path' });
            return NextResponse.json({
              stdout: `Created isolated Python virtual environment in ${venvDir}/ (Python 3.12.12)\nActivate with: source ${venvDir}/bin/activate (macOS/Linux) or ${venvDir}\\Scripts\\activate (Windows)\n`,
              stderr: '',
              exitCode: 0,
              cwd,
            });
          }

          if (modName === 'pip' || modName === 'pip3') {
            return await runPipSubcommand(args.slice(3));
          }
        }

        if (firstArg === '-c') {
          const inlineCode = args.slice(2).join(' ');
          const { executeCodeResiliently } = await import('@/features/code-arena/execution-engine');
          const execRes = await executeCodeResiliently({ language: 'python', code: inlineCode, stdin });
          return NextResponse.json({ stdout: execRes.stdout, stderr: execRes.stderr, exitCode: execRes.exitCode ?? 0, cwd });
        }

        const srcArg = firstArg;
        if (!srcArg) {
          return NextResponse.json({ stdout: '', stderr: 'python: missing script filename\n', exitCode: 1, cwd });
        }

        let srcPath = '';
        try {
          srcPath = resolvePath(srcArg);
        } catch (e: any) {
          return NextResponse.json({ stdout: '', stderr: `python: ${e.message}\n`, exitCode: 1, cwd });
        }

        const { exists, kind, content } = await checkExists(srcPath);
        if (!exists) {
          return NextResponse.json({ stdout: '', stderr: `python: can't open file '${srcArg}': No such file or directory\n`, exitCode: 1, cwd });
        }
        if (kind !== 'file') {
          return NextResponse.json({ stdout: '', stderr: `python: '${srcArg}' is a directory\n`, exitCode: 1, cwd });
        }

        // Execute via Resilient Execution Engine
        const { executeCodeResiliently } = await import('@/features/code-arena/execution-engine');
        const execRes = await executeCodeResiliently({ language: 'python', code: content || '', stdin });

        return NextResponse.json({ stdout: execRes.stdout, stderr: execRes.stderr, exitCode: execRes.exitCode ?? 0, cwd });
      }

      case 'node': {
        const srcArg = args[1];
        if (!srcArg) {
          return NextResponse.json({ stdout: '', stderr: 'node: missing script filename\n', exitCode: 1, cwd });
        }

        let srcPath = '';
        try {
          srcPath = resolvePath(srcArg);
        } catch (e: any) {
          return NextResponse.json({ stdout: '', stderr: `node: ${e.message}\n`, exitCode: 1, cwd });
        }

        const { exists, kind, content } = await checkExists(srcPath);
        if (!exists) {
          return NextResponse.json({ stdout: '', stderr: `node: internal/modules/cjs/loader: Cannot find module '${srcArg}'\n`, exitCode: 1, cwd });
        }
        if (kind !== 'file') {
          return NextResponse.json({ stdout: '', stderr: `node: '${srcArg}' is a directory\n`, exitCode: 1, cwd });
        }

        // Run Node.js on Resilient Execution Engine
        const { executeCodeResiliently } = await import('@/features/code-arena/execution-engine');
        const execRes = await executeCodeResiliently({ language: 'javascript', code: content || '', stdin });

        return NextResponse.json({ stdout: execRes.stdout, stderr: execRes.stderr, exitCode: execRes.exitCode ?? 0, cwd });
      }

      case 'java': {
        const classArg = args[1];
        if (!classArg) {
          return NextResponse.json({ stdout: '', stderr: 'java: missing class name\n', exitCode: 1, cwd });
        }

        // Try looking up either "Class" or "Class.class" virtual executable
        let classPath = '';
        try {
          classPath = resolvePath(classArg.endsWith('.class') ? classArg : `${classArg}.class`);
        } catch (e: any) {
          return NextResponse.json({ stdout: '', stderr: `java: ${e.message}\n`, exitCode: 1, cwd });
        }

        const { exists, content } = await checkExists(classPath);
        if (!exists || !content || !content.startsWith('__VIRTUAL_EXE__:java:')) {
          return NextResponse.json({ stdout: '', stderr: `Error: Could not find or load main class ${classArg}\n`, exitCode: 1, cwd });
        }

        const srcPath = content.split(':')[2];
        const { exists: srcExists, content: srcCode } = await checkExists(srcPath);
        if (!srcExists || !srcCode) {
          return NextResponse.json({ stdout: '', stderr: `Error: Source file for class ${classArg} was deleted\n`, exitCode: 1, cwd });
        }

        // Run java on Resilient Execution Engine
        const { executeCodeResiliently } = await import('@/features/code-arena/execution-engine');
        const execRes = await executeCodeResiliently({ language: 'java', code: srcCode, stdin });

        return NextResponse.json({ stdout: execRes.stdout, stderr: execRes.stderr, exitCode: execRes.exitCode ?? 0, cwd });
      }

      default: {
        // Check if user is executing a local virtual binary, e.g., ./main
        if (primaryCmd.startsWith('./')) {
          const exeName = primaryCmd.slice(2);
          let exePath = '';
          try {
            exePath = resolvePath(exeName);
          } catch (e: any) {
            return NextResponse.json({ stdout: '', stderr: `bash: ${primaryCmd}: ${e.message}\n`, exitCode: 1, cwd });
          }

          const { exists, content } = await checkExists(exePath);
          if (!exists) {
            return NextResponse.json({ stdout: '', stderr: `bash: ${primaryCmd}: No such file or directory\n`, exitCode: 1, cwd });
          }
          if (!content || !content.startsWith('__VIRTUAL_EXE__:')) {
            return NextResponse.json({ stdout: '', stderr: `bash: ${primaryCmd}: Permission denied\n`, exitCode: 1, cwd });
          }

          const parts = content.split(':');
          const lang = parts[1];
          const srcPath = parts[2];

          const { exists: srcExists, content: srcCode } = await checkExists(srcPath);
          if (!srcExists || !srcCode) {
            return NextResponse.json({ stdout: '', stderr: `bash: ${primaryCmd}: source code file deleted\n`, exitCode: 1, cwd });
          }

          const { executeCodeResiliently } = await import('@/features/code-arena/execution-engine');
          const execRes = await executeCodeResiliently({ language: lang || 'cpp', code: srcCode, stdin });

          return NextResponse.json({ stdout: execRes.stdout, stderr: execRes.stderr, exitCode: execRes.exitCode ?? 0, cwd });
        }

        // Shell helpers: source, ., .venv activation, deactivate, openssl, grep
        if (
          (primaryCmd === 'source' || primaryCmd === '.') &&
          args[1]?.includes('activate')
        ) {
          const venvCfg = await checkExists(resolvePath('.venv/pyvenv.cfg'));
          if (!venvCfg.exists) {
            return NextResponse.json({
              stdout: '',
              stderr: `bash: ${args[1]}: No such file or directory. Run python3 -m venv .venv first.\n`,
              exitCode: 1,
              cwd,
            });
          }
          return NextResponse.json({
            stdout: 'Activated virtual environment (.venv)\n',
            stderr: '',
            exitCode: 0,
            cwd,
            venvName: '.venv',
          });
        }

        if (primaryCmd.replace(/\\/g, '/').endsWith('/Scripts/activate') || primaryCmd.replace(/\\/g, '/').endsWith('/bin/activate')) {
          const venvCfg = await checkExists(resolvePath('.venv/pyvenv.cfg'));
          if (!venvCfg.exists) {
            return NextResponse.json({
              stdout: '',
              stderr: `${primaryCmd}: Not found. Run python3 -m venv .venv first.\n`,
              exitCode: 1,
              cwd,
            });
          }
          return NextResponse.json({
            stdout: 'Activated virtual environment (.venv)\n',
            stderr: '',
            exitCode: 0,
            cwd,
            venvName: '.venv',
          });
        }

        if (primaryCmd === 'deactivate') {
          return NextResponse.json({ stdout: 'Deactivated virtual environment.\n', stderr: '', exitCode: 0, cwd, venvName: null });
        }

        if (primaryCmd === 'openssl' && args[1] === 'rand') {
          const { randomBytes } = await import('node:crypto');
          const mode = args[2];
          const len = Math.min(128, Math.max(4, parseInt(args[3] || '32', 10) || 32));
          const buf = randomBytes(len);
          const out = mode === '-base64' ? buf.toString('base64') : buf.toString('hex');
          return NextResponse.json({ stdout: out + '\n', stderr: '', exitCode: 0, cwd });
        }

        if (primaryCmd === 'grep') {
          const patArgs = args.filter((a) => a !== 'grep' && !a.startsWith('-'));
          const pat = patArgs[0] || '';
          const pathFilter = (patArgs[1] || '').replace(/\/+$/, '');
          const { data: files } = await supabase
            .from('student_workspace_files')
            .select('path, kind, content')
            .eq('student_id', user.id)
            .eq('kind', 'file');
          const matched: string[] = [];
          const re = new RegExp(pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), args.includes('-i') ? 'i' : '');
          for (const f of files || []) {
            if (pathFilter && !f.path.startsWith(pathFilter)) continue;
            const lines = (f.content || '').split('\n');
            lines.forEach((line: string, idx: number) => {
              if (re.test(line)) matched.push(`${f.path}:${idx + 1}:${line}`);
            });
          }
          return NextResponse.json({ stdout: matched.join('\n') + (matched.length ? '\n' : ''), stderr: '', exitCode: 0, cwd });
        }

        // Unknown command
        return NextResponse.json({ 
          stdout: '', 
          stderr: `bash: ${primaryCmd}: command not found\n`, 
          exitCode: 127, 
          cwd 
        });
      }
    }
  } catch (err: any) {
    console.error('Error executing command:', err);
    return NextResponse.json({ 
      stdout: '', 
      stderr: `bash: internal server error: ${err.message || 'unknown'}\n`, 
      exitCode: 1, 
      cwd: '' 
    });
  }
}

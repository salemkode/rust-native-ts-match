use std::{
    env, fs,
    io::{self, Read},
    process,
};

fn main() {
    let mut args = env::args().skip(1);
    let input = match args.next().as_deref() {
        Some("--stdin") | None => {
            let mut buf = String::new();
            io::stdin().read_to_string(&mut buf).unwrap_or_else(|err| {
                eprintln!("native-ts-match: failed to read stdin: {err}");
                process::exit(1);
            });
            buf
        }
        Some(path) => fs::read_to_string(path).unwrap_or_else(|err| {
            eprintln!("native-ts-match: failed to read {path}: {err}");
            process::exit(1);
        }),
    };

    let output = native_ts_match::transform_source(&input);
    print!("{output}");
}

// Reads Motor Town's pak files and writes the raw material for the guide:
//   <outDir>/MotorTown/Content/...json      cargo tables and delivery-point blueprints
//   <outDir>/map_delivery_points.json       every delivery point placed on the Jeju map, with its location
//   <outDir>/worldmap.jpg                   the in-game world map texture
//
// Usage: extract <pakDir> <usmapFile> <outDir> <aesKeyHex>
// Exit code 2 means the mappings file is out of date for this game build.
using CUE4Parse.Compression;
using CUE4Parse.Encryption.Aes;
using CUE4Parse.FileProvider;
using CUE4Parse.MappingsProvider.Usmap;
using CUE4Parse.UE4.Assets.Exports;
using CUE4Parse.UE4.Assets.Exports.Texture;
using CUE4Parse.UE4.Objects.Core.Math;
using CUE4Parse.UE4.Objects.Core.Misc;
using CUE4Parse.UE4.Objects.UObject;
using CUE4Parse.UE4.Versions;
using CUE4Parse_Conversion.Options;
using CUE4Parse_Conversion.Textures;
using Newtonsoft.Json;
using SkiaSharp;

if (args.Length < 4)
{
    Console.Error.WriteLine("Usage: extract <pakDir> <usmapFile> <outDir> <aesKeyHex>");
    return 1;
}
var (pakDir, usmap, outDir, key) = (args[0], args[1], args[2], args[3]);

const string DeliveryPoints = "MotorTown/Content/Objects/Mission/Delivery/DeliveryPoint/";
string[] assetPrefixes = { "MotorTown/Content/DataAsset/Cargos_", DeliveryPoints };
const string MapPackage = "MotorTown/Content/Maps/Jeju/Jeju_World.umap";
const string MapTexture = "MotorTown/Content/UI/InGame/Map/WorldMap/T_WorldMap_Jeju.T_WorldMap_Jeju";
const int MapTextureSize = 2048;

Serilog.Log.Logger = new Serilog.LoggerConfiguration().MinimumLevel.Warning().WriteTo.Sink(new ParseErrorSink()).CreateLogger();
// Passing an explicit path makes CUE4Parse download the standalone Oodle DLL there if it is missing.
OodleHelper.Initialize(Path.Combine(AppContext.BaseDirectory, "oo2core_9_win64.dll"));

var provider = new DefaultFileProvider(pakDir, SearchOption.TopDirectoryOnly, new VersionContainer(EGame.GAME_UE5_5));
provider.MappingsContainer = new FileUsmapTypeMappingsProvider(usmap);
provider.Initialize();
provider.SubmitKey(new FGuid(), new FAesKey(key));
provider.PostMount();
if (provider.Files.Count == 0)
{
    Console.Error.WriteLine("No files could be read from the paks. Check the pak folder and the AES key.");
    return 1;
}

Directory.CreateDirectory(outDir);
int exported = 0, failed = 0;

// 1. cargo tables and delivery-point blueprints, exported whole
foreach (var (path, file) in provider.Files)
{
    if (!path.EndsWith(".uasset", StringComparison.OrdinalIgnoreCase)) continue;
    if (!assetPrefixes.Any(p => path.StartsWith(p, StringComparison.OrdinalIgnoreCase))) continue;
    try
    {
        var outPath = Path.Combine(outDir, Path.ChangeExtension(path, ".json"));
        Directory.CreateDirectory(Path.GetDirectoryName(outPath)!);
        File.WriteAllText(outPath, JsonConvert.SerializeObject(provider.LoadPackage(file).GetExports(), Formatting.Indented));
        exported++;
    }
    catch (Exception e)
    {
        Console.WriteLine($"FAIL {path}: {e.GetType().Name}: {e.Message}");
        failed++;
    }
}
Console.WriteLine($"Exported {exported} asset packages, {failed} failed");

// 2. delivery-point actors placed in the persistent level, with where they stand
var actors = new List<object>();
var mapFile = provider.Files.FirstOrDefault(f => f.Key.Equals(MapPackage, StringComparison.OrdinalIgnoreCase)).Value;
if (mapFile == null)
{
    Console.Error.WriteLine($"Map package not found: {MapPackage}");
    return 1;
}
foreach (var actor in provider.LoadPackage(mapFile).GetExports().Where(e => e.Class?.GetPathName().Contains("Objects/Mission/Delivery/DeliveryPoint/") == true))
{
    object? location = null;
    foreach (var componentName in new[] { "RootComponent", "SceneComponent", "InteractionCube", "Capsule" })
    {
        if (!actor.TryGetValue(out FPackageIndex index, componentName) || index.IsNull) continue;
        var component = index.Load<UObject>();
        if (component != null && component.TryGetValue(out FVector v, "RelativeLocation"))
        {
            location = new { v.X, v.Y, v.Z, From = componentName };
            break;
        }
    }
    actors.Add(new { Actor = actor, Location = location });
}
File.WriteAllText(Path.Combine(outDir, "map_delivery_points.json"), JsonConvert.SerializeObject(actors, Formatting.Indented));
Console.WriteLine($"Found {actors.Count} delivery point actors on the map");

// 3. world map texture
var texture = provider.LoadPackageObject<UTexture2D>(MapTexture);
object decoded = TextureDecoder.Decode(texture, new ExportOptions())!;
using SKBitmap bitmap = decoded is SKBitmap sk ? sk : (SKBitmap)decoded.GetType().Assembly.GetTypes()
    .SelectMany(t => t.GetMethods(System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.Static))
    .First(m => m.Name == "ToSkBitmap" && m.GetParameters().Length == 1 && m.GetParameters()[0].ParameterType.IsInstanceOfType(decoded))
    .Invoke(null, new[] { decoded })!;
var scale = Math.Min(1.0, (double)MapTextureSize / Math.Max(bitmap.Width, bitmap.Height));
using var resized = bitmap.Resize(new SKImageInfo((int)(bitmap.Width * scale), (int)(bitmap.Height * scale)), SKFilterQuality.High);
using var image = SKImage.FromBitmap(resized);
using var jpeg = image.Encode(SKEncodedImageFormat.Jpeg, 82);
File.WriteAllBytes(Path.Combine(outDir, "worldmap.jpg"), jpeg.ToArray());
Console.WriteLine($"Wrote worldmap.jpg {resized.Width}x{resized.Height}");

// A stale mappings file does not crash CUE4Parse. It logs an error and silently drops properties,
// so the guide would come out with missing recipes. Treat that as a failure.
if (ParseErrorSink.Errors > 0)
{
    Console.Error.WriteLine($"{ParseErrorSink.Errors} blueprints could not be read in full. The .usmap mappings file does not match this game build.");
    foreach (var m in ParseErrorSink.Messages.Take(5)) Console.Error.WriteLine("   " + m);
    return 2;
}
return failed > 0 ? 1 : 0;

public class ParseErrorSink : Serilog.Core.ILogEventSink
{
    public static int Errors;
    public static readonly List<string> Messages = new();
    public void Emit(Serilog.Events.LogEvent e)
    {
        if (e.Level < Serilog.Events.LogEventLevel.Error) return;
        var message = e.RenderMessage();
        if (!message.Contains("Default__")) return;
        Errors++;
        var inner = e.Exception;
        while (inner?.InnerException != null) inner = inner.InnerException;
        Messages.Add(message + " :: " + inner?.Message?.Split('\n')[0]);
    }
}
